"""Speech for the spoken safety check: Microsoft neural voices through `edge-tts`, streamed and cached on disk.

`edge-tts` uses the read-aloud service of the Edge browser: free and keyless, but unofficial. It usually
answers in 1–2 s, sometimes takes ten times longer or drops the connection. So nothing waits for it:

* `prepare()` registers one of Qorgan's lines, starts synthesis in the background (up to three attempts)
  and returns the URL at once;
* `GET /api/tts/<key>.mp3` serves the cached clip, or streams the audio of the running job as it arrives
  (the browser starts playing from the first bytes); a client that hangs up does not stop the job;
* `warm_up()` synthesises the fixed lines at startup, `scripts/prerender_voice.py` the scripted demo.

The browser falls back to its own voice if no audio comes in a few seconds. Only lines the server itself
registered can be synthesised (the URL is a hash), so the endpoint is not a free text-to-speech relay.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import re
from collections import OrderedDict
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel

from app.config import get_settings
from app.tasks import scam_trainer
from app.tasks.safety_dialog import OPENING, SAY, Lang

log = logging.getLogger("app.qorgan.voice")

_KEY: Final = re.compile(r"^[0-9a-f]{32}$")
_TICKS_PER_SECOND: Final = 10_000_000  # edge-tts offsets are in 100 ns units
_MAX_LINES: Final = 512
_ATTEMPTS: Final = 3
_RETRY_DELAY_S = 1.0  # times the attempt number; tests set 0


class SpokenWord(BaseModel):
    at: float
    """Seconds from the start of the clip."""
    text: str


class Speech(BaseModel):
    url: str
    words: list[SpokenWord]
    """Word timings; empty until the clip has been synthesised once (the browser then estimates)."""
    voice: str


@dataclass
class _Job:
    """One synthesis in flight. Readers follow `chunks` until `done`."""

    chunks: list[bytes] = field(default_factory=list)
    done: bool = False
    changed: asyncio.Condition = field(default_factory=asyncio.Condition)


_lines: OrderedDict[str, tuple[str, str]] = OrderedDict()  # key -> (text, voice) registered by `prepare`
_jobs: dict[str, _Job] = {}
_tasks: set[asyncio.Task[None]] = set()  # strong references: the loop keeps only weak ones


Role = Literal["guard", "caller"]
"""Who speaks: Qorgan, or the «scammer» of the training call (a different, male voice)."""


def _voice(lang: Lang, role: Role) -> str:
    s = get_settings()
    if role == "caller":
        return s.tts_caller_kk if lang == "kk" else s.tts_caller_ru
    return s.tts_voice_kk if lang == "kk" else s.tts_voice_ru


def _key(voice: str, text: str) -> str:
    rate = get_settings().tts_rate
    return hashlib.sha256(f"{voice}|{rate}|{text}".encode()).hexdigest()[:32]


def _paths(key: str) -> tuple[Path, Path]:
    folder = get_settings().tts_cache_dir
    return folder / f"{key}.mp3", folder / f"{key}.json"


def _cached_words(key: str) -> list[SpokenWord] | None:
    clip, meta = _paths(key)
    if not (clip.is_file() and meta.is_file()):
        return None
    try:
        return [SpokenWord.model_validate(w) for w in json.loads(meta.read_text("utf-8"))]
    except (ValueError, TypeError):
        return None


def audio_file(key: str) -> Path | None:
    """The cached clip for `/api/tts/<key>.mp3`, or None."""
    if not _KEY.match(key) or _cached_words(key) is None:
        return None
    return _paths(key)[0]


def _write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)  # readers never see half a file


def _save(key: str, audio: bytes, words: list[SpokenWord]) -> None:
    clip, meta = _paths(key)
    _write(clip, audio)  # the clip first: the timings file is what marks a clip as cached
    _write(meta, json.dumps([w.model_dump() for w in words], ensure_ascii=False).encode())


async def _edge(text: str, voice: str) -> AsyncIterator[bytes | SpokenWord]:
    import edge_tts  # optional dependency: without it the browser voice is used

    communicate = edge_tts.Communicate(
        text,
        voice,
        rate=get_settings().tts_rate,
        boundary="WordBoundary",
        connect_timeout=8,
        receive_timeout=15,
    )
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            yield chunk.get("data", b"")
        elif chunk["type"] == "WordBoundary":
            yield SpokenWord(at=round(chunk.get("offset", 0) / _TICKS_PER_SECOND, 3), text=chunk.get("text", ""))


async def _synthesise(key: str, text: str, voice: str, job: _Job) -> None:
    try:
        for attempt in range(1, _ATTEMPTS + 1):
            audio = bytearray()
            words: list[SpokenWord] = []
            try:
                async for part in _edge(text, voice):
                    if isinstance(part, SpokenWord):
                        words.append(part)
                    elif part:
                        audio += part
                        async with job.changed:
                            job.chunks.append(part)
                            job.changed.notify_all()
            except Exception as exc:
                log.warning("edge-tts attempt %d/%d failed: %s", attempt, _ATTEMPTS, type(exc).__name__)
                if job.chunks:  # half a clip went out already: a second take would not match it
                    return
                await asyncio.sleep(attempt * _RETRY_DELAY_S)
                continue
            if audio:
                _save(key, bytes(audio), words)
                _lines.pop(key, None)
            return
    finally:
        async with job.changed:
            job.done = True
            job.changed.notify_all()
        _jobs.pop(key, None)


def _start(key: str) -> _Job | None:
    """The running job for a registered line, starting it if needed (needs a running event loop)."""
    if (job := _jobs.get(key)) is not None:
        return job
    line = _lines.get(key)
    if line is None:
        return None
    job = _jobs[key] = _Job()
    task = asyncio.get_running_loop().create_task(_synthesise(key, *line, job))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return job


def prepare(text: str, lang: Lang, role: Role = "guard") -> Speech | None:
    """Register one of Qorgan's lines, start its synthesis and return its URL without waiting."""
    settings = get_settings()
    text = " ".join(text.split())
    if settings.tts_engine == "off" or not text:
        return None
    voice = _voice(lang, role)
    key = _key(voice, text)
    words = _cached_words(key)
    if words is None:
        _lines[key] = (text, voice)
        _lines.move_to_end(key)
        while len(_lines) > _MAX_LINES:
            _lines.popitem(last=False)
        with contextlib.suppress(RuntimeError):  # no running loop (sync caller): the first GET starts it
            _start(key)
    return Speech(url=f"/api/tts/{key}.mp3", words=words or [], voice=voice)


def stream(key: str) -> AsyncIterator[bytes] | None:
    """Audio of a registered line as it is synthesised, or None if the key is unknown."""
    if not _KEY.match(key):
        return None
    job = _start(key)
    if job is None:
        return None

    async def follow() -> AsyncIterator[bytes]:
        sent = 0

        def ready() -> bool:
            return len(job.chunks) > sent or job.done

        while True:
            async with job.changed:
                await job.changed.wait_for(ready)
                fresh = job.chunks[sent:]
                finished = job.done
            for chunk in fresh:
                yield chunk
            sent += len(fresh)
            if finished and sent >= len(job.chunks):
                return

    return follow()


async def speak(text: str, lang: Lang, role: Role = "guard") -> Speech | None:
    """Synthesise and cache a line completely (warm-up, pre-rendering, tests). None if the voice failed."""
    speech = prepare(text, lang, role)
    if speech is None or speech.words:
        return speech
    key = speech.url.rsplit("/", 1)[1].removesuffix(".mp3")
    audio = stream(key)
    if audio is None:
        return None
    async for _ in audio:
        pass
    words = _cached_words(key)
    return speech.model_copy(update={"words": words}) if words is not None else None


async def warm_up() -> None:
    """Synthesise the fixed lines ahead of the first visitor; a failure only costs the first play."""
    if get_settings().tts_engine == "off":
        return
    lines: list[tuple[str, Lang]] = [(OPENING[lang], lang) for lang in ("ru", "kk")]
    lines += [(phrases[lang], lang) for phrases in SAY.values() for lang in ("ru", "kk")]
    for text, lang in lines:
        await speak(text, lang)
    for lang in ("ru", "kk"):
        await speak(scam_trainer.OPENING[lang], lang, "caller")

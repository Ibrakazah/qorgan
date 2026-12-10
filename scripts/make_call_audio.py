"""Builds the scam-call recording for the «Звонок» section of the site (macOS only: uses `say` and `afconvert`).

Every line is spoken by a Microsoft neural voice through edge-tts (Dmitry — the caller, Russian; Aigul — Saule,
Kazakh; free, no key, needs internet), band-passed to the
300–3400 Hz telephone channel with a little line noise, and joined with pauses. Writes:
  web/src/assets/call/scam-call.m4a — the audio
  web/src/assets/call/call-data.ts  — line timings, marked phrases and a loudness envelope for the waveform

To use a human recording instead: keep LINES as they are, record each line, and replace `speak()`.
Run: .venv/bin/python scripts/make_call_audio.py
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "src" / "assets" / "call"
RATE = 22050
FRAME = 0.04  # envelope step, seconds

# who: caller | saule. marks: phrase inside the text → pressure technique it shows (names match the site's legend).
LINES: list[dict[str, object]] = [
    {
        "who": "caller",
        "text": "Здравствуйте, Сауле Ахметовна. Вас беспокоит служба безопасности банка.",
        "marks": [["служба безопасности банка", "Авторитет"]],
    },
    {
        "who": "caller",
        "text": "На ваше имя только что оформили кредит на два миллиона тенге.",
        "marks": [["оформили кредит", "Страх"]],
    },
    {
        "who": "saule",
        "text": "Қандай несие? Мен ешқандай несие алған жоқпын…",
        "ru": "Какой кредит? Я никакого кредита не брала…",
        "marks": [],
    },
    {
        "who": "caller",
        "text": "Чтобы его отменить, нужно срочно перевести деньги на защищённый счёт.",
        "marks": [["срочно", "Срочность"], ["защищённый счёт", "«Безопасный счёт»"]],
    },
    {
        "who": "caller",
        "text": "Трубку не кладите и никому не говорите, даже дочери.",
        "marks": [["Трубку не кладите", "Держат на линии"], ["никому не говорите", "Изоляция"]],
    },
    {
        "who": "caller",
        "text": "Откройте приложение банка. Я продиктую, что нажимать.",
        "marks": [["Я продиктую", "Диктовка"]],
    },
    {
        "who": "saule",
        "text": "Жарайды, қазір аударамын.",
        "ru": "Хорошо, сейчас переведу.",
        "marks": [],
    },
]

VOICE = {"caller": ("ru-RU-DmitryNeural", "+6%"), "saule": ("kk-KZ-AigulNeural", "-6%")}
GAP = {"caller": 0.42, "saule": 0.6}  # silence before a line of this speaker


SOURCE = ROOT / "scripts" / "voice_src" / "call"  # recorded lines (ElevenLabs): 01.mp3 … 07.mp3


def speak(text: str, who: str, tmp: Path, index: int) -> np.ndarray:
    """A recorded line from `SOURCE` when there is one, else a neural voice through edge-tts."""
    path = tmp / "line.wav"
    recorded = SOURCE / f"{index + 1:02d}.mp3"
    if recorded.exists() and recorded.stat().st_size > 1000:
        _decode(recorded, path)
        return _read(path)
    import edge_tts

    voice, rate = VOICE[who]
    mp3 = tmp / "line.mp3"
    for attempt in range(12):  # the free service drops connections now and then
        try:
            asyncio.run(edge_tts.Communicate(text, voice, rate=rate).save(str(mp3)))
            break
        except (edge_tts.exceptions.EdgeTTSException, TimeoutError, OSError):
            if attempt == 11:
                raise
            time.sleep(2 + attempt * 2)
    _decode(mp3, path)
    return _read(path)


def _decode(src: Path, wav: Path) -> None:
    subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{RATE}", "-c", "1", str(src), str(wav)], check=True)


def _read(path: Path) -> np.ndarray:
    with wave.open(str(path)) as w:
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    # trim the silence around the speech
    loud = np.flatnonzero(np.abs(pcm) > 0.01)
    return pcm[max(0, loud[0] - 400) : loud[-1] + 800] if loud.size else pcm


def phone_line(x: np.ndarray) -> np.ndarray:
    """Telephone channel: 300–3400 Hz band, soft saturation, a little hiss."""
    sos = butter(4, [300, 3400], btype="bandpass", fs=RATE, output="sos")
    y = sosfilt(sos, x)
    y = np.tanh(y * 2.2) / np.tanh(2.2)
    rng = np.random.default_rng(7)
    y = y + rng.normal(0, 0.004, y.size)
    return (y / max(1e-6, np.abs(y).max()) * 0.85).astype(np.float32)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    chunks: list[np.ndarray] = [np.zeros(int(0.35 * RATE), np.float32)]
    t = 0.35
    lines = []
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        for i, line in enumerate(LINES):
            who = str(line["who"])
            if i:
                gap = np.zeros(int(GAP[who] * RATE), np.float32)
                chunks.append(gap)
                t += gap.size / RATE
            pcm = speak(str(line["text"]), who, tmp, i)
            chunks.append(pcm)
            lines.append({**line, "start": round(t, 3), "end": round(t + pcm.size / RATE, 3)})
            t += pcm.size / RATE
    chunks.append(np.zeros(int(0.6 * RATE), np.float32))
    audio = phone_line(np.concatenate(chunks))

    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / "call.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((audio * 32767).astype(np.int16).tobytes())
        m4a = OUT / "scam-call.m4a"
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", str(wav), str(m4a)], check=True)

    step = int(FRAME * RATE)
    rms = np.sqrt(np.convolve(audio**2, np.ones(step) / step, mode="same"))[::step]
    env = np.clip(rms / max(1e-6, np.percentile(rms, 98)), 0, 1)
    data = {
        "duration": round(audio.size / RATE, 3),
        "frame": FRAME,
        "envelope": [round(float(v), 2) for v in env],
        "lines": lines,
    }
    (OUT / "call-data.ts").write_text(
        "// Generated by scripts/make_call_audio.py — do not edit by hand.\n"
        'import type { CallData } from "../../components/ui/call-types";\n\n'
        f"const data: CallData = {json.dumps(data, ensure_ascii=False)};\n\nexport default data;\n",
        encoding="utf-8",
    )
    print(f"{data['duration']} s, {len(lines)} lines → {OUT}")


if __name__ == "__main__":
    main()

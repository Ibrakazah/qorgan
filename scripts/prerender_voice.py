"""Pre-render the scripted runs of the spoken check: Claude's replies and their neural voice, on disk.

The two runs on the site («Сауле под диктовку», «Перевод маме», RU and KZ) send fixed answers, so their
Claude replies land in the LLM disk cache and their audio in the voice cache. After one run of this script
(with internet and ANTHROPIC_API_KEY) both replay from disk at once, even if the voice service is slow.

    make voice            # or: .venv/bin/python scripts/prerender_voice.py
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.llm import get_llm  # noqa: E402
from app.qorgan import service, voice  # noqa: E402
from app.tasks.safety_dialog import OPENING, DialogTurn, Lang  # noqa: E402

SCRIPT = json.loads((ROOT / "web/src/components/ui/voice-runs.json").read_text("utf-8"))


async def play(name: str, lang: Lang) -> bool:
    ok = await voice.speak(OPENING[lang], lang) is not None
    turns = [DialogTurn(role="qorgan", text=OPENING[lang])]
    for answer in SCRIPT["runs"][name]["answers"][lang]:
        turns.append(DialogTurn(role="client", text=answer))
        started = time.perf_counter()
        reply = await service.assistant_turn(turns, lang)
        spoken = await voice.speak(reply["reply"], lang)
        ok = ok and spoken is not None
        print(
            f"  {name}/{lang}: {reply['stage']:<5} risk {reply['risk']:>3}  claude={reply['ai_mode']:<5} "
            f"voice={'ok' if spoken else 'FAILED'}  {time.perf_counter() - started:4.1f}s  «{reply['reply'][:60]}…»"
        )
        turns.append(DialogTurn(role="qorgan", text=reply["reply"]))
        if reply["stage"] != "ask":
            break
    return ok


async def main() -> int:
    if SCRIPT["opening"] != OPENING:
        print("voice-runs.json and app/tasks/safety_dialog.py disagree on the opening line")
        return 1
    if get_llm().mock:
        print("No ANTHROPIC_API_KEY in .env: the replies would be the offline ones. Add the key first.")
        return 1
    results = [await play(name, lang) for name in SCRIPT["runs"] for lang in ("ru", "kk")]
    await get_llm().aclose()
    if all(results):
        print("Done: both runs replay from disk.")
        return 0
    print("Some lines have no voice yet (the service is unstable); run again later — cached lines are kept.")
    return 2


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))

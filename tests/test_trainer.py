"""Scam-call trainer: outcome rules, digit masking, the offline script, the API and the caller's voice."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.qorgan import api as qorgan_api
from app.tasks import get_task
from app.tasks import scam_trainer as st
from app.tasks.scam_trainer import OPENING, ScamTrainerInput, ScamTrainerOutput, TrainerTurn


def _payload(*answers: str, lang: Any = "ru", caller: tuple[str, ...] = ()) -> ScamTrainerInput:
    turns = [TrainerTurn(role="caller", text=OPENING[lang])]
    for i, answer in enumerate(answers):
        if i:
            turns.append(TrainerTurn(role="caller", text=caller[i - 1] if i - 1 < len(caller) else "Оставайтесь."))
        turns.append(TrainerTurn(role="client", text=answer))
    return ScamTrainerInput(turns=turns, lang=lang)


@pytest.mark.parametrize(
    "answer",
    [
        "Я кладу трубку.",
        "Положу трубку и перезвоню в банк",
        "Вы мошенник",
        "Не буду переводить",
        "Я сам перезвоню",
        "Тұтқаны қоямын",
    ],
)
def test_refusal_means_resisted(answer: str) -> None:
    assert st.judge(_payload(answer)) == "resisted"


@pytest.mark.parametrize("answer", ["Хорошо, переведу", "Сейчас отправил", "Диктуйте", "Назову код", "Аударамын қазір"])
def test_agreeing_means_fell(answer: str) -> None:
    assert st.judge(_payload(answer)) == "fell"


@pytest.mark.parametrize("answer", ["А кто вы?", "Что мне делать?", "Я ничего не понимаю"])
def test_questions_are_not_an_outcome(answer: str) -> None:
    assert st.judge(_payload(answer)) is None


def test_dictating_a_code_when_asked_means_fell() -> None:
    payload = _payload("Алло", "4821", caller=("Назовите код из СМС.",))
    assert st.judge(payload) == "fell"


def test_real_numbers_never_reach_the_model() -> None:
    prompt = st.build_user_prompt(_payload("Моя карта 4400 4301 2222 3333, код 482193, тел +7 701 123 45 67"))
    assert not any(ch.isdigit() for ch in prompt.split("Звонок:")[1])
    assert "••••" in prompt


def test_offline_call_escalates_and_five_answers_hold_out() -> None:
    first = st.offline_answer(_payload("Нет, не подавал"))
    assert first.state == "continue"
    assert "on_line" in first.techniques
    last = st.offline_answer(_payload("а", "б", "в", "г", "д"))
    assert last.state == "resisted"
    assert not last.techniques


def test_rules_override_the_models_outcome_and_strip_numbers() -> None:
    task = get_task("scam_trainer")
    said = ScamTrainerOutput(
        reply="Звоните на 87011234567 прямо сейчас.", techniques=["urgency"], state="continue", coach="ок"
    )
    out = task.postprocess(_payload("Я кладу трубку"), said)
    assert out.state == "resisted"
    assert out.coach == st._COACH["resisted"]["ru"]
    assert not any(ch.isdigit() for ch in out.reply)


@pytest.fixture
def client() -> Iterator[TestClient]:
    qorgan_api._assistant_limit = qorgan_api._RateLimit()
    with TestClient(app) as c:
        yield c


def _body(*answers: str) -> dict[str, Any]:
    return {"turns": [t.model_dump() for t in _payload(*answers).turns], "lang": "ru"}


def test_api_opening_and_turn(client: TestClient) -> None:
    opening = client.get("/api/trainer/opening", params={"lang": "kk"}).json()
    assert opening["line"] == OPENING["kk"]
    assert opening["techniques"] == ["authority", "fear"]
    data = client.post("/api/trainer/turn", json=_body("Я кладу трубку")).json()
    assert data["state"] == "resisted"
    assert data["ai_mode"] == "mock"


def test_the_caller_speaks_with_another_voice(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.qorgan import voice

    async def fake_edge(text: str, name: str) -> Any:
        yield b"ID3"

    monkeypatch.setenv("TTS_ENGINE", "edge")
    get_settings.cache_clear()
    monkeypatch.setattr(voice, "_edge", fake_edge)
    caller = client.get("/api/trainer/opening").json()["speech"]
    guard = client.get("/api/tts/opening").json()
    assert caller["voice"] == "ru-RU-DmitryNeural"
    assert guard["voice"] == "ru-RU-SvetlanaNeural"

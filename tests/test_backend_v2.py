"""Backend v2: transactions across threads, the event journal and its live stream, the analyst queue."""

from __future__ import annotations

import asyncio
import sqlite3
import threading
import time
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.qorgan import service, store
from app.qorgan.api import event_stream
from app.qorgan.auth import Principal
from app.qorgan.bank_sim import SCENARIOS
from app.qorgan.risk import TransferRequest

SC = {s.id: s for s in SCENARIOS}
ANALYST = {"Authorization": "Bearer demo-analyst"}


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[None]:
    monkeypatch.setenv("QORGAN_DB", str(tmp_path / "q.db"))
    service.reset_demo()
    yield


@pytest.fixture
def api(db: None) -> Iterator[TestClient]:
    with TestClient(app) as c:
        yield c


def _answer(scenario: str) -> str:
    answer = SC[scenario].suggested_answer
    assert answer
    return answer


def _req(scenario: str, **override: Any) -> TransferRequest:
    s = SC[scenario]
    fields: dict[str, Any] = {
        "client_id": s.client_id,
        "recipient_id": s.recipient_id,
        "amount": s.amount,
        "purpose": s.purpose,
        "session": s.session,
    }
    return TransferRequest(**(fields | override))


# --- transactions ---------------------------------------------------------------------------------


def test_failed_transaction_leaves_no_trace(db: None) -> None:
    before = store.last_event_seq()
    with pytest.raises(RuntimeError), store.tx():
        store.put("stoplist", "x", "2026-01-01T00:00:00+00:00", {"recipient_id": "x"})
        store.append_event("test", "2026-01-01T00:00:00+00:00", {})
        raise RuntimeError("boom")
    assert store.get("stoplist", "x") is None
    assert store.last_event_seq() == before


def test_parallel_confirms_cannot_overdraw(db: None, monkeypatch: pytest.MonkeyPatch) -> None:
    """Two warned transfers of 400 000 ₸ from a 640 000 ₸ account, confirmed at the same moment from two
    threads (stand-ins for two worker processes): exactly one goes through."""
    ids = [service.create_transfer(_req("rent", amount=400_000))["id"] for _ in range(2)]
    assert [service.get_transfer(i)["status"] for i in ids] == ["awaiting_confirmation"] * 2

    real = service.available_balance

    def slow_balance(client_id: str) -> int:  # widen the race window between the check and the write
        value = real(client_id)
        time.sleep(0.2)
        return value

    monkeypatch.setattr(service, "available_balance", slow_balance)
    outcomes: list[str] = []
    barrier = threading.Barrier(2)

    def worker(transfer_id: str) -> None:
        barrier.wait()
        try:
            service.confirm(transfer_id)
            outcomes.append("ok")
        except service.FlowError:
            outcomes.append("409")

    threads = [threading.Thread(target=worker, args=(i,)) for i in ids]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(outcomes) == ["409", "ok"]
    assert real("erlan") >= 0


def test_find_uses_filters_and_rejects_bad_fields(db: None) -> None:
    saule = store.find("transfers", client_id="saule")
    assert saule and all(d["client_id"] == "saule" for d in saule)
    assert store.find("transfers", client_id="saule", status=()) == []
    with pytest.raises(ValueError):
        bad: dict[str, Any] = {"client_id') OR 1=1 --": "x"}
        store.find("transfers", **bad)


# --- event journal --------------------------------------------------------------------------------


def _kinds(events: list[dict[str, Any]]) -> list[str]:
    return [e["kind"] for e in events]


def test_reset_emits_one_event_not_forty(api: TestClient) -> None:
    body = api.get("/api/events", headers=ANALYST).json()
    assert _kinds(body["events"]) == ["demo.reset"]
    assert body["next"] == body["events"][-1]["seq"]


def test_events_follow_the_access_rules(api: TestClient) -> None:
    start = store.last_event_seq()
    t = service.create_transfer(_req("fake_security"))
    asyncio.run(service.answer_safety_check(t["id"], _answer("fake_security")))

    def seen(token: str) -> list[str]:
        return _kinds(api.get("/api/events", params={"after": start}, headers=_bearer(token)).json()["events"])

    assert seen("demo-analyst") == ["transfer.created", "alert.created", "transfer.updated"]
    assert seen("demo-client-saule") == ["transfer.created", "transfer.updated"]
    assert seen("demo-client-erlan") == []
    assert seen("demo-trusted-saule") == ["alert.created"]  # no amounts, no recipient: only the alert
    assert seen("demo-trusted-erlan") == []


def test_cursor_skips_hidden_events(db: None) -> None:
    start = store.last_event_seq()
    service.create_transfer(_req("normal"))  # Saule's transfer: invisible to Erlan
    items, cursor = service.events_for(("client", "erlan"), start)
    assert items == [] and cursor > start  # the cursor still moves on: no re-reading the same rows


def test_stream_requires_a_token(api: TestClient) -> None:
    assert api.get("/api/events/stream").status_code == 401
    assert api.get("/api/events/stream", params={"token": "nope"}).status_code == 401


def test_stream_delivers_changes(db: None) -> None:
    start = store.last_event_seq()
    t = service.create_transfer(_req("normal"))

    async def first_event() -> str:
        gen = event_stream(Principal(role="client", client_id="saule"), start, poll_s=0.01)
        try:
            assert (await anext(gen)).startswith("retry:")
            return await asyncio.wait_for(anext(gen), timeout=2)
        finally:
            await gen.aclose()

    chunk = asyncio.run(first_event())
    assert "event: transfer.created" in chunk and t["id"] in chunk and chunk.endswith("\n\n")


# --- analyst queue --------------------------------------------------------------------------------


def _held(scenario: str) -> dict[str, Any]:
    t = service.create_transfer(_req(scenario))
    return asyncio.run(service.answer_safety_check(t["id"], _answer(scenario)))


def test_trusted_scam_answer_raises_priority(db: None) -> None:
    doc = _held("fake_security")
    before = service.case_view(service.get_transfer(doc["id"]))["priority"]
    service.respond_alert(doc["alert_id"], "scam")
    after = service.case_view(service.get_transfer(doc["id"]))
    assert after["priority"] > before or after["priority"] == 100
    assert any("мошенники" in r for r in after["priority_reasons"])


def test_held_cases_come_first_by_priority(db: None) -> None:
    _held("olx")
    _held("fake_security")
    cases = service.list_cases()
    held = [c for c in cases if c["status"] == "held"]
    assert cases[: len(held)] == held
    assert [c["priority"] for c in held] == sorted((c["priority"] for c in held), reverse=True)


def test_sla_turns_overdue(db: None) -> None:
    doc = service.get_transfer(_held("olx")["id"])
    held_at = datetime.fromisoformat(doc["held_at"])
    fresh = service.case_view(doc, held_at + timedelta(minutes=5))
    late = service.case_view(doc, held_at + timedelta(minutes=service.SLA_MINUTES + 1))
    assert not fresh["overdue"] and late["overdue"]
    assert late["priority"] >= fresh["priority"]


def test_case_filters(api: TestClient) -> None:
    _held("olx")
    held = api.get("/api/cases", params={"status": "held"}, headers=ANALYST).json()
    assert held and {c["status"] for c in held} == {"held"}
    assert api.get("/api/cases", params={"status": "nonsense"}, headers=ANALYST).status_code == 422
    assert len(api.get("/api/cases", params={"limit": 1}, headers=ANALYST).json()) == 1


def test_fresh_database_waits_for_a_busy_peer(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Two uvicorn workers open a brand-new database at the same moment: the one that loses the race
    must wait for the lock, not crash on startup with «database is locked»."""
    path = tmp_path / "fresh.db"
    monkeypatch.setenv("QORGAN_DB", str(path))
    peer = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
    peer.execute("BEGIN IMMEDIATE")  # the other worker is mid-way through creating the schema
    timer = threading.Timer(0.3, lambda: peer.execute("COMMIT"))
    timer.start()
    try:
        assert store.all_docs("transfers") == []
    finally:
        timer.join()
        peer.close()


# --- risk preview ---------------------------------------------------------------------------------


def test_preview_matches_the_real_score_and_saves_nothing(api: TestClient) -> None:
    s = SC["fake_security"]
    body = {"client_id": s.client_id, "recipient_id": s.recipient_id, "amount": s.amount, "purpose": s.purpose,
            "session": s.session.model_dump()}  # fmt: skip
    seq, count = store.last_event_seq(), len(store.all_docs("transfers"))
    preview = api.post("/api/risk/preview", json=body, headers=_bearer("demo-client-saule")).json()
    assert store.last_event_seq() == seq and len(store.all_docs("transfers")) == count
    real = api.post("/api/transfers", json=body, headers=_bearer("demo-client-saule")).json()["assessment"]
    assert preview["score"] == real["score"] and preview["level"] == real["level"]
    assert api.post("/api/risk/preview", json=body, headers=_bearer("demo-client-erlan")).status_code == 403


# --- pilot requests -------------------------------------------------------------------------------


def test_pilot_request_is_stored_once_and_visible_to_the_analyst_only(api: TestClient) -> None:
    assert api.post("/api/pilot-requests", json={"email": "Risk@Bank.kz "}).status_code == 201
    assert api.post("/api/pilot-requests", json={"email": "risk@bank.kz"}).status_code == 201  # same request
    assert api.post("/api/pilot-requests", json={"email": "not-an-email"}).status_code == 422
    assert [r["email"] for r in api.get("/api/pilot-requests", headers=ANALYST).json()] == ["Risk@Bank.kz"]
    full = {"email": "cto@bank.kz", "name": "Айжан", "company": "Банк", "role": "Банк"}
    assert api.post("/api/pilot-requests", json=full).json()["company"] == "Банк"
    assert api.get("/api/pilot-requests", headers=_bearer("demo-client-saule")).status_code == 403
    analyst_kinds = _kinds(api.get("/api/events", headers=ANALYST).json()["events"])
    assert "pilot.requested" in analyst_kinds
    assert "pilot.requested" not in _kinds(
        api.get("/api/events", headers=_bearer("demo-client-saule")).json()["events"]
    )


def test_story_check_names_the_scam_script_and_saves_nothing(api: TestClient) -> None:
    who = _bearer(f"demo-client-{SCENARIOS[0].client_id}")
    before = len(api.get("/api/events", headers=ANALYST).json())
    story = "Звонит служба безопасности банка, говорят срочно перевести деньги на безопасный счёт"
    scam = api.post("/api/scripts/check", json={"text": story, "on_call": True}, headers=who)
    assert scam.status_code == 200
    assert scam.json()["script"] == "fake_bank_security"
    assert scam.json()["verdict"] == "hold"
    assert scam.json()["advice"]

    benign = api.post("/api/scripts/check", json={"text": "Возвращаю другу долг за вчерашний ужин"}, headers=who)
    assert benign.json()["script"] == "none"
    assert benign.json()["verdict"] == "clear"
    assert len(api.get("/api/events", headers=ANALYST).json()) == before


def test_story_check_needs_a_role_and_real_words(api: TestClient) -> None:
    assert api.post("/api/scripts/check", json={"text": "звонят из банка"}).status_code == 401
    who = _bearer(f"demo-client-{SCENARIOS[0].client_id}")
    assert api.post("/api/scripts/check", json={"text": "123 !!"}, headers=who).status_code == 422

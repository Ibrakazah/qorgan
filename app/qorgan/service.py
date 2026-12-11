"""Transfer lifecycle: assess → (confirm | safety check → hold/confirm) → analyst decision.

Statuses
  executed               — money sent (directly, after confirmation, or released by the analyst)
  awaiting_confirmation  — warning shown, client must confirm or cancel
  awaiting_answer        — safety check: client must explain the transfer
  held                   — cooling-off: case in the analyst queue, trusted contact notified
  blocked                — hard rule: remote-access app on the phone, no transfer at all
  cancelled_by_client    — client stopped the transfer (counts as prevented if risk was flagged)
  rejected               — analyst rejected the transfer and flagged the recipient

Every state change runs in one store transaction (`store.tx()`) and writes an event to the journal in
the same transaction, so the live stream (`/api/events/stream`) never shows a change that was rolled back.
"""

from __future__ import annotations

import random
import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

from pydantic import BaseModel, Field

from app.llm import get_llm
from app.qorgan import store, voice
from app.qorgan.bank_sim import CLIENTS, RECIPIENTS, SessionSignals, get_client, get_recipient
from app.qorgan.policy import AMBIGUOUS_NONE, SCRIPT_CONFIDENCE_TO_HOLD, decide_after_check
from app.qorgan.risk import RiskAssessment, TransferRequest, assess
from app.tasks import get_task
from app.tasks.safety_dialog import DialogTurn, Lang, SafetyDialogInput, SafetyDialogOutput
from app.tasks.scam_script import CLIENT_ADVICE, SCRIPT_TITLES, ScamScriptInput, ScamScriptOutput
from app.tasks.scam_trainer import ScamTrainerInput, ScamTrainerOutput, TrainerTurn

AnalystDecision = Literal["release", "reject", "false_positive"]
TrustedResponse = Literal["scam", "ok"]

OPEN_STATUSES: Final = ("awaiting_confirmation", "awaiting_answer", "held")
SPENDING_STATUSES: Final = ("executed", "held")  # held money is reserved: a release must not overdraw
NOT_COUNTED_STATUSES: Final = ("cancelled_by_client", "rejected", "blocked")

# Analyst queue: the bank calls the client back within this time after a hold (cooling-off SLA).
SLA_MINUTES: Final = 15
BIG_AMOUNT: Final = 500_000


class FlowError(Exception):
    """Action not allowed in the transfer's current status (→ HTTP 409)."""


class NotFoundError(KeyError):
    """Unknown transfer / alert / client / recipient (→ HTTP 404)."""


def _now() -> datetime:
    return datetime.now(UTC)


def _iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def _event(doc: dict[str, Any], actor: str, text: str) -> None:
    doc.setdefault("timeline", []).append({"at": _iso(_now()), "actor": actor, "text": text})


# --- persistence + event journal ----------------------------------------------------------------

_QUIET = threading.local()  # set while the demo history is replayed: no event per synthetic transfer


@contextmanager
def _quiet() -> Iterator[None]:
    _QUIET.on = True
    try:
        yield
    finally:
        _QUIET.on = False


def _emit(kind: str, data: dict[str, Any], *, client_id: str | None = None, transfer_id: str | None = None) -> None:
    if not getattr(_QUIET, "on", False):
        store.append_event(kind, _iso(_now()), data, client_id=client_id, transfer_id=transfer_id)


def _load(transfer_id: str) -> dict[str, Any]:
    doc = store.get("transfers", transfer_id)
    if doc is None:
        raise NotFoundError(transfer_id)
    return doc


def _save(doc: dict[str, Any], kind: str = "transfer.updated") -> dict[str, Any]:
    store.put("transfers", doc["id"], doc["created_at"], doc)
    _emit(kind, doc, client_id=doc["client_id"], transfer_id=doc["id"])
    return doc


def _save_alert(alert: dict[str, Any], kind: str = "alert.updated") -> None:
    store.put("alerts", alert["id"], alert["created_at"], alert)
    _emit(kind, alert, client_id=alert["client_id"], transfer_id=alert["transfer_id"])


# --- create -------------------------------------------------------------------------------------


def available_balance(client_id: str) -> int:
    """Profile balance minus money sent or reserved in this demo.

    Held transfers reserve their amount: otherwise a release by the analyst could overdraw the account.
    Synthetic history is already reflected in the profile balance.
    """
    spent = sum(
        int(d["amount"])
        for d in store.find("transfers", client_id=client_id, status=SPENDING_STATUSES)
        if not d.get("synthetic_history")
    )
    return get_client(client_id).balance - spent


def _recent_to_recipient(client_id: str, recipient_id: str) -> tuple[int, int]:
    """(count, sum) of this client's live transfers to this recipient in the last 24 h — catches splitting."""
    since = _iso(_now() - timedelta(hours=24))
    docs = [
        d
        for d in store.find("transfers", client_id=client_id, recipient_id=recipient_id)
        if not d.get("synthetic_history") and d["created_at"] >= since and d["status"] not in NOT_COUNTED_STATUSES
    ]
    return len(docs), sum(int(d["amount"]) for d in docs)


def balances() -> dict[str, int]:
    return {cid: available_balance(cid) for cid in CLIENTS}


def create_transfer(req: TransferRequest, idempotency_key: str | None = None) -> dict[str, Any]:
    # One transaction: the balance check, the split-transfer lookup, the insert and the idempotency record
    # cannot interleave with a parallel transfer of the same client, even from another worker process.
    with store.tx():
        return _create_transfer(req, idempotency_key)


def _create_transfer(req: TransferRequest, idempotency_key: str | None) -> dict[str, Any]:
    fingerprint = req.model_dump_json()
    if idempotency_key:
        seen = store.get("idempotency", idempotency_key)
        if seen is not None:  # retried request: return the same transfer, never a second one
            if seen.get("request") != fingerprint:
                raise FlowError("Этот Idempotency-Key уже использован для другого перевода")
            return _load(seen["transfer_id"])
    if req.client_id not in CLIENTS:
        raise NotFoundError(req.client_id)
    if req.recipient_id not in RECIPIENTS:
        raise NotFoundError(req.recipient_id)
    client, recipient = get_client(req.client_id), get_recipient(req.recipient_id)
    balance = available_balance(client.id)
    if req.amount > balance:
        raise FlowError(f"Недостаточно средств: доступно {balance} ₸")
    stoplisted = store.get("stoplist", recipient.id) is not None
    recent = _recent_to_recipient(client.id, recipient.id)
    assessment = assess(req, client, recipient, balance=balance, stoplisted=stoplisted, recent_to_recipient=recent)
    status = {"allow": "executed", "warn": "awaiting_confirmation", "safety_check": "awaiting_answer"}[assessment.level]
    if req.session.remote_access_app:  # mandatory rule (ARDFM, per media): no transfers under remote control
        status = "blocked"
    doc: dict[str, Any] = {
        "id": "T-" + uuid.uuid4().hex[:8].upper(),
        "created_at": _iso(_now()),
        "client_id": client.id,
        "client_name": client.name,
        "recipient_id": recipient.id,
        "recipient_name": recipient.display_name,
        "recipient_bank": recipient.bank,
        "amount": req.amount,
        "purpose": req.purpose,
        "session": req.session.model_dump(),
        "assessment": assessment.model_dump(),
        "status": status,
        "check": None,
        "alert_id": None,
        "held_at": None,
        "trusted_response": None,
        "analyst": None,
        "synthetic_history": False,
        "timeline": [],
    }
    _event(doc, "система", f"Оценка риска: {assessment.score}/100 → {assessment.level}")
    if assessment.mule_pattern:
        _event(doc, "система", "Получатель похож на дроп — перевод проверит специалист при любом ответе")
    if status == "executed":
        _event(doc, "система", "Перевод выполнен без дополнительных проверок")
    if status == "blocked":
        _event(doc, "система", "Перевод заблокирован: на телефоне активно приложение удалённого доступа")
    _save(doc, "transfer.created")
    if idempotency_key:
        entry = {"transfer_id": doc["id"], "request": fingerprint}
        store.put("idempotency", idempotency_key, doc["created_at"], entry)
    return doc


def preview(req: TransferRequest) -> RiskAssessment:
    """The risk engine's verdict for a transfer that is NOT made: no record, no event, no balance check.
    Powers the «try it» simulator on the site; same inputs as `create_transfer`, so the same score."""
    if req.client_id not in CLIENTS:
        raise NotFoundError(req.client_id)
    if req.recipient_id not in RECIPIENTS:
        raise NotFoundError(req.recipient_id)
    client, recipient = get_client(req.client_id), get_recipient(req.recipient_id)
    return assess(
        req,
        client,
        recipient,
        balance=available_balance(client.id),
        stoplisted=store.get("stoplist", recipient.id) is not None,
        recent_to_recipient=_recent_to_recipient(client.id, recipient.id),
    )


def _close_alert(doc: dict[str, Any], reason: str) -> None:
    """The trusted contact's buttons make no sense once the transfer is decided."""
    if doc.get("alert_id"):
        alert = store.get("alerts", doc["alert_id"])
        if alert is not None and alert["status"] == "new":
            alert["status"] = "closed"
            alert["closed_reason"] = reason
            _save_alert(alert)


# --- client actions -----------------------------------------------------------------------------


def confirm(transfer_id: str) -> dict[str, Any]:
    with store.tx():
        doc = _load(transfer_id)
        if doc["status"] != "awaiting_confirmation":
            raise FlowError(f"Подтверждение недоступно в статусе {doc['status']}")
        balance = available_balance(doc["client_id"])
        if doc["amount"] > balance:
            raise FlowError(f"Недостаточно средств: доступно {balance} ₸")
        doc["status"] = "executed"
        _event(doc, "клиент", "Клиент подтвердил перевод после предупреждения")
        return _save(doc)


def cancel(transfer_id: str) -> dict[str, Any]:
    with store.tx():
        doc = _load(transfer_id)
        if doc["status"] not in OPEN_STATUSES:
            raise FlowError(f"Отмена недоступна в статусе {doc['status']}")
        doc["status"] = "cancelled_by_client"
        _event(doc, "клиент", "Клиент отменил перевод")
        _close_alert(doc, "клиент сам отменил перевод")
        return _save(doc)


async def check_story(text: str, on_call: bool) -> dict[str, Any]:
    """Which scam script a told story looks like. Same classifier and hold threshold as the safety check,
    but nothing is stored: it powers the composer on the site."""
    payload = ScamScriptInput(answer=text, on_call=on_call)
    result = await get_task("scam_script").run(payload)
    out: ScamScriptOutput = result.output
    if out.script != "none" and out.confidence >= SCRIPT_CONFIDENCE_TO_HOLD:
        verdict = "hold"
    elif out.script != "none" or out.confidence < AMBIGUOUS_NONE:
        verdict = "attention"
    else:
        verdict = "clear"
    return {
        "script": out.script,
        "title": SCRIPT_TITLES[out.script],
        "verdict": verdict,
        "confidence": out.confidence,
        "signals": out.signals,
        "advice": CLIENT_ADVICE[out.script],
        "ai_mode": "rules" if get_llm().mock else "llm",
    }


async def assistant_turn(turns: list[DialogTurn], lang: Lang) -> dict[str, Any]:
    """One step of the spoken safety check on the site. Nothing is stored: it is a demo of the dialogue,
    the real transfer flow keeps using `answer_safety_check`."""
    payload = SafetyDialogInput(turns=turns, lang=lang)
    result = await get_task("safety_dialog").run(payload)
    out: SafetyDialogOutput = result.output
    meta = result.meta
    speech = voice.prepare(out.reply, lang)  # the URL now, the audio streams when the browser asks
    return {
        **out.model_dump(),
        "title": SCRIPT_TITLES[out.script],
        "advice": CLIENT_ADVICE[out.script],
        "ai_mode": meta.source,
        "model": meta.model if meta.source in ("llm", "cache") else "offline",
        "latency_ms": round(meta.latency_ms),
        "speech": speech.model_dump() if speech else None,
    }


async def trainer_turn(turns: list[TrainerTurn], lang: Lang) -> dict[str, Any]:
    """One exchange of the training call: the «scammer»'s next line and how the client is doing."""
    result = await get_task("scam_trainer").run(ScamTrainerInput(turns=turns, lang=lang))
    out: ScamTrainerOutput = result.output
    meta = result.meta
    speech = voice.prepare(out.reply, lang, "caller")
    return {
        **out.model_dump(),
        "ai_mode": meta.source,
        "model": meta.model if meta.source in ("llm", "cache") else "offline",
        "latency_ms": round(meta.latency_ms),
        "speech": speech.model_dump() if speech else None,
    }


async def answer_safety_check(transfer_id: str, answer: str, instructed: bool = False) -> dict[str, Any]:
    doc = _load(transfer_id)
    if doc["status"] != "awaiting_answer":
        raise FlowError(f"Проверка недоступна в статусе {doc['status']}")
    task = get_task("scam_script")
    payload = ScamScriptInput(
        answer=answer, transfer_purpose=doc["purpose"] or None, on_call=bool(doc["session"]["on_call"])
    )
    result = await task.run(payload)  # no transaction is open across this await
    with store.tx():
        # Meanwhile the client may have cancelled or a second answer may have landed. Re-read and decide on
        # the current record, never overwrite it with the stale copy.
        doc = _load(transfer_id)
        if doc["status"] != "awaiting_answer":
            raise FlowError(f"Перевод уже изменён (статус {doc['status']}), ответ не применён")
        verdict: ScamScriptOutput = result.output
        decision, why = decide_after_check(
            doc["assessment"]["score"],
            verdict,
            bool(doc["assessment"].get("mule_pattern")),
            instructed,
            bool(doc["assessment"].get("coerced")),
        )
        doc["check"] = {
            "answer": answer,
            "instructed": instructed,
            "verdict": verdict.model_dump(),
            "script_title": SCRIPT_TITLES[verdict.script],
            "advice": CLIENT_ADVICE[verdict.script],
            "source": result.meta.source,
            "decision": decision,
            "decision_reason": why,
        }
        _event(
            doc,
            "ИИ",
            f"Сценарий: {SCRIPT_TITLES[verdict.script]} (уверенность {verdict.confidence:.0%}, {result.meta.source})",
        )
        if decision == "hold":
            _hold(doc, why)
        else:
            doc["status"] = "awaiting_confirmation"
            _event(doc, "система", why)
        return _save(doc)


def _hold(doc: dict[str, Any], why: str) -> None:
    doc["status"] = "held"
    doc["held_at"] = _iso(_now())
    _event(doc, "система", f"Перевод задержан до проверки специалистом: {why}")
    client = get_client(doc["client_id"])
    if client.trusted_contact is not None:
        alert_id = "A-" + uuid.uuid4().hex[:8].upper()
        check = doc.get("check") or {}
        alert = {
            "id": alert_id,
            "created_at": _iso(_now()),
            "transfer_id": doc["id"],
            "client_id": client.id,
            "client_name": client.name,
            "contact": client.trusted_contact.model_dump(),
            # Banking secrecy: no amount and no recipient — only the fact of the hold and the scheme.
            "script_title": (
                check.get("script_title")
                if (check.get("verdict") or {}).get("script") not in (None, "none")
                else "перевод на счёт, похожий на «дроп»"
                if doc["assessment"].get("mule_pattern")
                else None
            ),
            "on_call": doc["session"]["on_call"],
            "delivery": _delivery(doc["session"]),
            "status": "new",
            "responded_at": None,
        }
        _save_alert(alert, "alert.created")
        doc["alert_id"] = alert_id
        tc = client.trusted_contact
        when = "сразу" if alert["delivery"] == "now" else "в 08:00 (тихие часы)"
        _event(doc, "система", f"Уведомление доверенному лицу: {tc.name} ({tc.relation}), {when}")


QUIET_FROM, QUIET_TO = 23, 8


def _delivery(session: dict[str, Any]) -> Literal["now", "morning"]:
    """Quiet hours 23:00–08:00: the money is already held, so nobody is woken up for nothing.
    Exception: the client is on a call right now — a call from the trusted contact breaks it."""
    hour = session.get("local_hour")
    quiet = hour is not None and (hour >= QUIET_FROM or hour < QUIET_TO)
    return "morning" if quiet and not session.get("on_call") else "now"


# --- trusted contact ----------------------------------------------------------------------------


def list_alerts(client_id: str | None = None) -> list[dict[str, Any]]:
    return store.find("alerts", client_id=client_id) if client_id is not None else store.all_docs("alerts")


def get_alert(alert_id: str) -> dict[str, Any]:
    alert = store.get("alerts", alert_id)
    if alert is None:
        raise NotFoundError(alert_id)
    return alert


def respond_alert(alert_id: str, response: TrustedResponse) -> dict[str, Any]:
    with store.tx():
        alert = get_alert(alert_id)
        if alert["status"] != "new":
            raise FlowError("На это уведомление уже ответили или перевод уже решён")
        alert["status"] = response
        alert["responded_at"] = _iso(_now())
        _save_alert(alert)
        doc = _load(alert["transfer_id"])
        doc["trusted_response"] = response
        text = "считает, что это мошенники" if response == "scam" else "подтверждает, что перевод ожидаемый"
        _event(doc, "доверенное лицо", f"{alert['contact']['name']} {text}")
        if response == "scam":
            _event(doc, "система", "Приоритет кейса повышен: близкий человек подтвердил мошенничество")
        _save(doc)
        return alert


# --- analyst ------------------------------------------------------------------------------------


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts)


def case_view(doc: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    """A transfer as the analyst queue sees it: + priority (0–100, with reasons) and the call-back SLA."""
    now = now or _now()
    a = doc["assessment"]
    reasons: list[str] = [f"балл риска {a['score']}"]
    priority = int(a["score"])
    sla_due: str | None = None
    overdue = False
    if doc["status"] == "held":
        held_at = _parse(doc.get("held_at") or doc["created_at"])
        due = held_at + timedelta(minutes=SLA_MINUTES)
        sla_due, overdue = _iso(due), now > due
        if doc.get("trusted_response") == "scam":
            priority += 25
            reasons.append("доверенное лицо: «это мошенники»")
        if a.get("mule_pattern"):
            priority += 10
            reasons.append("получатель похож на дроп")
        if doc["amount"] >= BIG_AMOUNT:
            priority += 10
            reasons.append(f"сумма ≥ {BIG_AMOUNT:,} ₸".replace(",", " "))
        if overdue:
            priority += 15
            reasons.append(f"просрочен SLA {SLA_MINUTES} мин")
    return {
        **doc,
        "priority": min(priority, 100),
        "priority_reasons": reasons,
        "sla_due_at": sla_due,
        "overdue": overdue,
    }


def list_cases(status: str | None = None, limit: int = 200) -> list[dict[str, Any]]:
    """Every transfer that got friction. Held ones first, by priority; the rest newest first."""
    docs = store.find("transfers", status=status) if status else store.all_docs("transfers")
    now = _now()
    views = [case_view(d, now) for d in docs if d["assessment"]["level"] != "allow"]
    held = sorted((v for v in views if v["status"] == "held"), key=lambda v: -v["priority"])  # stable sort
    return (held + [v for v in views if v["status"] != "held"])[:limit]


def analyst_decide(transfer_id: str, decision: AnalystDecision, note: str = "") -> dict[str, Any]:
    with store.tx():
        doc = _load(transfer_id)
        if doc["status"] != "held":
            raise FlowError(f"Решение аналитика недоступно в статусе {doc['status']}")
        doc["analyst"] = {"decision": decision, "note": note, "at": _iso(_now())}
        if decision == "reject":
            doc["status"] = "rejected"
            entry = {"recipient_id": doc["recipient_id"], "transfer_id": doc["id"]}
            store.put("stoplist", doc["recipient_id"], _iso(_now()), entry)
            _emit("stoplist.added", entry, transfer_id=doc["id"])
            _event(doc, "аналитик", "Перевод отклонён; получатель — в стоп-листе банка, инцидент — для АФЦ (симуляция)")
            _close_alert(doc, "аналитик отклонил перевод")
        else:
            doc["status"] = "executed"
            label = "ложное срабатывание" if decision == "false_positive" else "проверено"
            _event(doc, "аналитик", f"Перевод выпущен ({label})")
            _close_alert(doc, "аналитик выпустил перевод")
        return _save(doc)


def stoplist() -> list[str]:
    return [d["recipient_id"] for d in store.all_docs("stoplist")]


def get_transfer(transfer_id: str) -> dict[str, Any]:
    return _load(transfer_id)


# --- pilot requests (the site's call to action) ------------------------------------------------------


def add_pilot_request(
    email: str, source: str = "site", name: str = "", company: str = "", role: str = ""
) -> dict[str, Any]:
    """A bank (or a person) asks to join the pilot. The same email twice is one request."""
    with store.tx():
        key = email.lower()
        existing = store.get("pilot_requests", key)
        if existing is not None:
            return existing
        doc = {
            "id": key,
            "email": email,
            "name": name,
            "company": company,
            "role": role,
            "source": source,
            "created_at": _iso(_now()),
        }
        store.put("pilot_requests", key, doc["created_at"], doc)
        _emit("pilot.requested", {"email": email}, transfer_id=None)
        return doc


def pilot_requests() -> list[dict[str, Any]]:
    return store.all_docs("pilot_requests")


# --- live events ----------------------------------------------------------------------------------

Viewer = tuple[str, str | None]  # (role, client_id)


def visible_event(event: store.Event, viewer: Viewer) -> dict[str, Any] | None:
    """What this viewer may see of an event, or None. Same rules as the REST endpoints:
    analyst — everything; client — own transfers; trusted contact — only the alerts of their person
    (an alert carries no amount and no recipient: banking secrecy)."""
    role, client_id = viewer
    out = {"seq": event.seq, "at": event.at, "kind": event.kind, "data": event.data}
    if event.kind == "demo.reset" or role == "analyst":
        return out
    if event.client_id != client_id:
        return None
    if role == "client" and event.kind.startswith("transfer."):
        return out
    if role == "trusted" and event.kind.startswith("alert."):
        return out
    return None


def events_for(viewer: Viewer, after: int, limit: int = 200) -> tuple[list[dict[str, Any]], int]:
    """Visible events after `after` and the cursor to continue from (it advances past hidden events too)."""
    batch = store.events_after(after, limit)
    cursor = batch[-1].seq if batch else after
    return [v for e in batch if (v := visible_event(e, viewer)) is not None], cursor


def last_event_seq() -> int:
    return store.last_event_seq()


# --- metrics ------------------------------------------------------------------------------------


class Metrics(BaseModel):
    transfers_total: int
    synthetic_history: int = Field(description="Сколько из них — синтетическая демо-история.")
    friction_rate: float = Field(description="Доля переводов, где было хоть какое-то вмешательство.")
    by_level: dict[str, int]
    by_status: dict[str, int]
    open_cases: int
    overdue_cases: int = Field(default=0, description=f"Задержанные переводы, где прошло больше {SLA_MINUTES} мин.")
    prevented_count: int
    prevented_amount: int = Field(
        description="Сумма отклонённых аналитиком и отменённых клиентом рискованных переводов, ₸."
    )
    false_positives: int
    scripts: dict[str, int]
    ai_sources: dict[str, int]
    trusted_responses: dict[str, int]


def metrics() -> Metrics:
    docs = store.all_docs("transfers")
    now = _now()
    by_level: dict[str, int] = {}
    by_status: dict[str, int] = {}
    scripts: dict[str, int] = {}
    sources: dict[str, int] = {}
    trusted: dict[str, int] = {}
    prevented_count = prevented_amount = fp = overdue = 0
    for d in docs:
        level, status = d["assessment"]["level"], d["status"]
        by_level[level] = by_level.get(level, 0) + 1
        by_status[status] = by_status.get(status, 0) + 1
        if level != "allow" and status in ("rejected", "cancelled_by_client", "blocked"):
            prevented_count += 1
            prevented_amount += d["amount"]
        if status == "held" and case_view(d, now)["overdue"]:
            overdue += 1
        if (d.get("analyst") or {}).get("decision") == "false_positive":
            fp += 1
        if d.get("check"):
            s = d["check"]["verdict"]["script"]
            scripts[s] = scripts.get(s, 0) + 1
            src = d["check"]["source"]
            sources[src] = sources.get(src, 0) + 1
        if d.get("trusted_response"):
            trusted[d["trusted_response"]] = trusted.get(d["trusted_response"], 0) + 1
    total = len(docs)
    friction = sum(v for k, v in by_level.items() if k != "allow")
    return Metrics(
        transfers_total=total,
        synthetic_history=sum(1 for d in docs if d.get("synthetic_history")),
        friction_rate=round(friction / total, 3) if total else 0.0,
        by_level=by_level,
        by_status=by_status,
        open_cases=by_status.get("held", 0),
        overdue_cases=overdue,
        prevented_count=prevented_count,
        prevented_amount=prevented_amount,
        false_positives=fp,
        scripts=scripts,
        ai_sources=sources,
        trusted_responses=trusted,
    )


# --- demo ---------------------------------------------------------------------------------------

_HISTORY_ROUTES: Final = (
    ("saule", "grandson", 8_000, 25_000),
    ("saule", "mom", 10_000, 40_000),
    ("erlan", "landlord", 200_000, 200_000),
    ("erlan", "friend", 5_000, 60_000),
    ("erlan", "mom", 20_000, 80_000),
)


def reset_demo(history_size: int = 40, seed: int = 7) -> Metrics:
    """Wipe the DB and replay synthetic everyday transfers through the REAL risk engine.

    The history makes the friction-rate metric meaningful: it shows how often honest, everyday
    transfers would be bothered. It is synthetic and flagged as such in every record. One transaction:
    nobody sees a half-reset database; the stream gets a single `demo.reset` event instead of 40.
    """
    with store.tx():
        store.wipe()
        rng = random.Random(seed)
        start = _now() - timedelta(days=7)
        with _quiet():
            for i in range(history_size):
                client_id, recipient_id, lo, hi = rng.choice(_HISTORY_ROUTES)
                amount = rng.randrange(lo, hi + 1, 1_000)
                session = SessionSignals(
                    on_call=rng.random() < 0.08,  # people do talk on the phone while paying family
                    caller_unknown=False,
                    local_hour=rng.choice([9, 12, 14, 18, 20, 22]),
                )
                req = TransferRequest(client_id=client_id, recipient_id=recipient_id, amount=amount, session=session)
                doc = create_transfer(req)
                doc["created_at"] = _iso(start + timedelta(hours=4 * i))
                doc["synthetic_history"] = True
                if doc["status"] != "executed":  # everyday transfers that got a warning: the client confirmed
                    doc["status"] = "executed"
                    _event(doc, "клиент", "Клиент подтвердил (синтетическая история)")
                store.put("transfers", doc["id"], doc["created_at"], doc)  # same id: overwrites, no duplicate
        result = metrics()
        _emit("demo.reset", result.model_dump())
        return result

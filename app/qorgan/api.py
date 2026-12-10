"""REST API of the Qorgan demo: client app, trusted contact, antifraud analyst, demo controls."""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncGenerator
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.llm import get_llm
from app.qorgan import service
from app.qorgan.auth import Principal, principal, require, stream_principal
from app.qorgan.bank_sim import CLIENTS, RECIPIENTS, SCENARIOS
from app.qorgan.risk import RiskAssessment, TransferRequest

Who = Annotated[Principal, Depends(principal)]

router = APIRouter(prefix="/api", tags=["Qorgan"])


class AnswerBody(BaseModel):
    answer: str = Field(min_length=1, max_length=1500)
    someone_instructing: bool = Field(
        default=False, description="Ответ «да» на вопрос «Вам сейчас кто-то говорит, что нажимать?»"
    )

    @field_validator("answer")
    @classmethod
    def meaningful(cls, value: str) -> str:
        value = value.strip()
        if sum(ch.isalpha() for ch in value) < 2:
            raise ValueError("Напишите своими словами, зачем вы переводите деньги")
        return value


class DecisionBody(BaseModel):
    decision: service.AnalystDecision
    note: str = Field(default="", max_length=500)


class AlertResponseBody(BaseModel):
    response: service.TrustedResponse


class StoryBody(BaseModel):
    text: str = Field(min_length=2, max_length=1500, description="Что человеку говорят или пишут, своими словами.")
    on_call: bool = False

    @field_validator("text")
    @classmethod
    def meaningful(cls, value: str) -> str:
        value = value.strip()
        if sum(ch.isalpha() for ch in value) < 2:
            raise ValueError("Напишите своими словами, что вам говорят")
        return value


class StoryCheck(BaseModel):
    script: str
    title: str
    verdict: Literal["hold", "attention", "clear"]
    confidence: float
    signals: list[str]
    advice: str
    ai_mode: Literal["rules", "llm"]


def _guard(fn: Any, *args: Any) -> Any:
    try:
        return fn(*args)
    except service.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"Не найдено: {exc.args[0]}") from None
    except service.FlowError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


@router.get("/demo/state")
async def demo_state() -> dict[str, Any]:
    return {
        "clients": [c.model_dump() for c in CLIENTS.values()],
        "recipients": [r.model_dump() for r in RECIPIENTS.values()],
        "scenarios": [s.model_dump() for s in SCENARIOS],
        "ai_mode": "mock" if get_llm().mock else "llm",
        "simulated": [
            "Данные клиентов и получателей — синтетика (BankSim)",
            "Сигналы телефона (звонок, удалённый доступ) задаются в демо-панели",
            "Уведомление доверенному лицу и передача в АФЦ — симуляция",
        ],
    }


@router.post("/demo/reset")
async def demo_reset(who: Who) -> service.Metrics:
    require(who, "analyst")
    return service.reset_demo()


@router.post("/scripts/check")
async def story_check(body: StoryBody, who: Who) -> StoryCheck:
    """Симулятор на главной: какой мошеннический сценарий похож на рассказ. Ничего не сохраняет."""
    require(who, "client", "analyst")
    return StoryCheck.model_validate(await service.check_story(body.text, body.on_call))


@router.post("/transfers")
async def create_transfer(
    req: TransferRequest,
    who: Who,
    idempotency_key: str | None = Header(default=None, max_length=100),
) -> dict[str, Any]:
    """Оценка перевода до исполнения. `Idempotency-Key`: повтор запроса вернёт тот же перевод."""
    require(who, "client", client_id=req.client_id)
    result: dict[str, Any] = _guard(service.create_transfer, req, idempotency_key)
    return result


@router.post("/risk/preview")
async def risk_preview(req: TransferRequest, who: Who) -> RiskAssessment:
    """Балл риска и причины для перевода, который НЕ создаётся: симулятор на сайте. Ничего не сохраняет."""
    require(who, "client", "analyst", client_id=req.client_id)
    result: RiskAssessment = _guard(service.preview, req)
    return result


@router.get("/balances")
async def get_balances(who: Who) -> dict[str, int]:
    require(who, "client", "analyst")
    all_balances = service.balances()
    if who.role == "client":
        return {k: v for k, v in all_balances.items() if k == who.client_id}
    return all_balances


@router.get("/stoplist")
async def get_stoplist(who: Who) -> list[str]:
    require(who, "analyst")
    return service.stoplist()


@router.get("/transfers/{transfer_id}")
async def get_transfer(transfer_id: str, who: Who) -> dict[str, Any]:
    result: dict[str, Any] = _guard(service.get_transfer, transfer_id)
    require(who, "client", "analyst", client_id=result["client_id"])
    return result


def _own_transfer(transfer_id: str, who: Principal) -> None:
    doc: dict[str, Any] = _guard(service.get_transfer, transfer_id)
    require(who, "client", client_id=doc["client_id"])


@router.post("/transfers/{transfer_id}/confirm")
async def confirm(transfer_id: str, who: Who) -> dict[str, Any]:
    _own_transfer(transfer_id, who)
    result: dict[str, Any] = _guard(service.confirm, transfer_id)
    return result


@router.post("/transfers/{transfer_id}/cancel")
async def cancel(transfer_id: str, who: Who) -> dict[str, Any]:
    _own_transfer(transfer_id, who)
    result: dict[str, Any] = _guard(service.cancel, transfer_id)
    return result


@router.post("/transfers/{transfer_id}/answer")
async def answer(transfer_id: str, body: AnswerBody, who: Who) -> dict[str, Any]:
    _own_transfer(transfer_id, who)
    try:
        return await service.answer_safety_check(transfer_id, body.answer, body.someone_instructing)
    except service.NotFoundError as exc:
        raise HTTPException(status_code=404, detail=f"Не найдено: {exc.args[0]}") from None
    except service.FlowError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


CaseStatus = Literal[
    "held", "awaiting_answer", "awaiting_confirmation", "executed", "rejected", "cancelled_by_client", "blocked"
]


@router.get("/cases")
async def cases(
    who: Who,
    status: CaseStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
) -> list[dict[str, Any]]:
    """Очередь аналитика: задержанные — сверху, по приоритету (0–100, с причинами) и SLA перезвона."""
    require(who, "analyst")
    return service.list_cases(status, limit)


@router.post("/cases/{transfer_id}/decision")
async def decide(transfer_id: str, body: DecisionBody, who: Who) -> dict[str, Any]:
    require(who, "analyst")
    result: dict[str, Any] = _guard(service.analyst_decide, transfer_id, body.decision, body.note)
    return result


@router.get("/alerts")
async def alerts(who: Who, client_id: str | None = None) -> list[dict[str, Any]]:
    require(who, "trusted", "analyst")
    if who.role == "trusted":
        client_id = who.client_id  # a trusted contact sees only their own person's alerts
    return service.list_alerts(client_id)


@router.post("/alerts/{alert_id}/respond")
async def respond(alert_id: str, body: AlertResponseBody, who: Who) -> dict[str, Any]:
    alert: dict[str, Any] = _guard(service.get_alert, alert_id)
    require(who, "trusted", client_id=alert["client_id"])
    result: dict[str, Any] = _guard(service.respond_alert, alert_id, body.response)
    return result


@router.get("/metrics")
async def get_metrics(who: Who) -> service.Metrics:
    require(who, "analyst")
    return service.metrics()


# --- pilot requests ------------------------------------------------------------------------------

EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")


class PilotRequestBody(BaseModel):
    email: str = Field(max_length=254)
    name: str = Field(default="", max_length=120)
    company: str = Field(default="", max_length=160)
    role: str = Field(default="", max_length=60)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        value = value.strip()
        if not EMAIL.match(value):
            raise ValueError("Нужен email вида name@bank.kz")
        return value


@router.post("/pilot-requests", status_code=201)
async def create_pilot_request(body: PilotRequestBody) -> dict[str, Any]:
    """Заявка на пилот с сайта. Без авторизации: это форма для гостей. Повтор того же email — та же заявка."""
    return service.add_pilot_request(
        body.email, name=body.name.strip(), company=body.company.strip(), role=body.role.strip()
    )


@router.get("/pilot-requests")
async def list_pilot_requests(who: Who) -> list[dict[str, Any]]:
    require(who, "analyst")
    return service.pilot_requests()


# --- live events ----------------------------------------------------------------------------------

STREAM_POLL_S = 0.4
STREAM_PING_S = 15.0


def _viewer(who: Principal) -> service.Viewer:
    return who.role, who.client_id


@router.get("/events")
async def events(
    who: Who, after: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=500)] = 200
) -> dict[str, Any]:
    """Журнал изменений после курсора `after` (по ролям, как REST). `next` — курсор для следующего запроса."""
    items, cursor = service.events_for(_viewer(who), after, limit)
    return {"events": items, "next": cursor}


async def event_stream(who: Principal, after: int, poll_s: float = STREAM_POLL_S) -> AsyncGenerator[str, None]:
    """Server-sent events: one `event:` per change, `id:` = journal seq (the browser resumes from it)."""
    viewer, cursor, idle = _viewer(who), after, 0.0
    yield "retry: 2000\n\n"
    while True:
        items, cursor = await asyncio.to_thread(service.events_for, viewer, cursor)
        for item in items:
            data = json.dumps(item, ensure_ascii=False)
            yield f"id: {item['seq']}\nevent: {item['kind']}\ndata: {data}\n\n"
        if items:
            idle = 0.0
            continue
        idle += poll_s
        if idle >= STREAM_PING_S:  # keeps proxies from closing a quiet connection
            yield ": ping\n\n"
            idle = 0.0
        await asyncio.sleep(poll_s)


@router.get("/events/stream")
async def events_stream(
    who: Annotated[Principal, Depends(stream_principal)],
    after: Annotated[int | None, Query(ge=0)] = None,
    last_event_id: Annotated[str | None, Header()] = None,
) -> StreamingResponse:
    """Живой поток событий (text/event-stream). Курсор: `Last-Event-ID` (переподключение браузера),
    иначе `?after=`, иначе — только новые события. Токен: заголовок или `?token=` (для EventSource)."""
    start = after
    if last_event_id and last_event_id.isdigit():
        start = int(last_event_id)
    if start is None:
        start = service.last_event_seq()
    return StreamingResponse(
        event_stream(who, start),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

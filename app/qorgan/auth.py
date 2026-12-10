"""Roles and access for the Qorgan API.

Three roles, as in a real bank:
  client   — acts only on their own transfers (token bound to client_id)
  trusted  — sees and answers only the alerts of the client who chose them
  analyst  — antifraud console: cases, decisions, metrics, stop-list, demo reset

In the bank the token comes from the mobile-app session (client, trusted contact) and from the
employee SSO (analyst). In this demo the tokens are fixed strings; they can be replaced with
QORGAN_TOKENS='{"token": "role:client_id"}' without code changes.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal

from fastapi import Header, HTTPException, Query

Role = Literal["client", "trusted", "analyst"]


@dataclass(frozen=True)
class Principal:
    role: Role
    client_id: str | None = None


DEMO_TOKENS: dict[str, str] = {
    "demo-client-saule": "client:saule",
    "demo-client-erlan": "client:erlan",
    "demo-trusted-saule": "trusted:saule",
    "demo-trusted-erlan": "trusted:erlan",
    "demo-analyst": "analyst:",
}


@lru_cache
def _tokens() -> dict[str, Principal]:
    raw = os.environ.get("QORGAN_TOKENS")
    table: dict[str, str] = json.loads(raw) if raw else DEMO_TOKENS
    out: dict[str, Principal] = {}
    for token, spec in table.items():
        role, _, client_id = spec.partition(":")
        if role not in ("client", "trusted", "analyst"):
            raise ValueError(f"Unknown role in QORGAN_TOKENS: {role}")
        out[token] = Principal(role=role, client_id=client_id or None)  # type: ignore[arg-type]
    return out


def _unauthorized() -> HTTPException:
    return HTTPException(status_code=401, detail="Нужна авторизация", headers={"WWW-Authenticate": "Bearer"})


def principal(authorization: str | None = Header(default=None)) -> Principal:
    """FastAPI dependency: `Authorization: Bearer <token>` → Principal, else 401."""
    scheme, _, token = (authorization or "").partition(" ")
    found = _tokens().get(token.strip()) if scheme.lower() == "bearer" else None
    if found is None:
        raise _unauthorized()
    return found


def stream_principal(
    authorization: str | None = Header(default=None), token: str | None = Query(default=None, max_length=200)
) -> Principal:
    """For the event stream: the browser's EventSource cannot send headers, so `?token=` is accepted too.
    In the bank this would be a short-lived stream ticket issued by the app session, not the session token."""
    if authorization:
        return principal(authorization)
    found = _tokens().get((token or "").strip())
    if found is None:
        raise _unauthorized()
    return found


def require(who: Principal, *roles: Role, client_id: str | None = None) -> None:
    """403 unless `who` has one of `roles`; client/trusted roles must also own `client_id`."""
    if who.role not in roles:
        raise HTTPException(status_code=403, detail="Недостаточно прав для этого действия")
    if who.role != "analyst" and client_id is not None and who.client_id != client_id:
        raise HTTPException(status_code=403, detail="Это действие доступно только владельцу счёта")

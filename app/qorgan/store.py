"""SQLite persistence for transfers, trusted-contact alerts, the stop-list and the event journal (stdlib only).

Records are JSON documents keyed by id; the fields the service filters on (client, recipient, status) are
indexed with expression indexes, so lookups do not scan and parse the whole table.

Concurrency: every read-modify-write in the service runs inside `tx()`, a `BEGIN IMMEDIATE` transaction.
SQLite then serialises writers across threads *and* processes (several uvicorn workers), so a balance
check and the transfer that spends it cannot interleave with another transfer. WAL mode lets readers
(the event stream, the analyst console) proceed while a writer holds the lock.

Path: QORGAN_DB (default .data/qorgan.db).
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

TABLES = ("transfers", "alerts", "stoplist", "idempotency", "pilot_requests")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS alerts (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stoplist (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS idempotency (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pilot_requests (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, doc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,  -- never reused, even after a demo reset: stream cursors stay valid
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    client_id TEXT,
    transfer_id TEXT,
    doc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_transfers_client ON transfers (json_extract(doc, '$.client_id'));
CREATE INDEX IF NOT EXISTS ix_transfers_recipient ON transfers (json_extract(doc, '$.recipient_id'));
CREATE INDEX IF NOT EXISTS ix_transfers_status ON transfers (json_extract(doc, '$.status'));
CREATE INDEX IF NOT EXISTS ix_alerts_client ON alerts (json_extract(doc, '$.client_id'));
CREATE INDEX IF NOT EXISTS ix_transfers_created ON transfers (created_at);
"""

_FIELD = re.compile(r"^[a-z_][a-z0-9_]*$")  # filter keys go into SQL text: identifiers only
_LOCAL = threading.local()  # the open transaction of this thread, if any
_READY: set[str] = set()  # databases whose schema and pragmas are already set up
_READY_LOCK = threading.Lock()


def db_path() -> Path:
    return Path(os.environ.get("QORGAN_DB", ".data/qorgan.db"))


def _open() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=10, isolation_level=None)  # autocommit: transactions are explicit
    conn.execute("PRAGMA busy_timeout = 10000")
    key = str(path.resolve())
    if key not in _READY:
        with _READY_LOCK:
            if key not in _READY:
                _init(conn)
                _READY.add(key)
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def _init(conn: sqlite3.Connection, attempts: int = 200) -> None:
    """WAL + schema, safe when several worker processes open a brand-new database at once.

    Switching the journal mode does not wait on the busy timeout — it fails at once with «database is
    locked» while a peer holds a lock — so it is retried. The schema goes in one BEGIN IMMEDIATE
    transaction, which does wait.
    """
    for attempt in range(attempts):
        try:
            if str(conn.execute("PRAGMA journal_mode").fetchone()[0]).lower() != "wal":
                conn.execute("PRAGMA journal_mode = WAL")
            conn.executescript(f"BEGIN IMMEDIATE;\n{_SCHEMA}\nCOMMIT;")
            return
        except sqlite3.OperationalError as exc:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            if "locked" not in str(exc) or attempt == attempts - 1:
                raise
            time.sleep(0.05)


@contextmanager
def _conn() -> Iterator[sqlite3.Connection]:
    """The current transaction's connection, or a short-lived one for a single statement."""
    current: sqlite3.Connection | None = getattr(_LOCAL, "conn", None)
    if current is not None:
        yield current
        return
    conn = _open()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def tx() -> Iterator[None]:
    """One write transaction around several store calls. A nested `tx()` joins the outer one.

    Never hold it across an `await`: the lock would block every other writer while the coroutine sleeps.
    """
    if getattr(_LOCAL, "conn", None) is not None:
        yield
        return
    conn = _open()
    conn.execute("BEGIN IMMEDIATE")
    _LOCAL.conn = conn
    try:
        yield
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    else:
        conn.execute("COMMIT")
    finally:
        _LOCAL.conn = None
        conn.close()


def _check(table: str) -> None:
    if table not in TABLES:
        raise ValueError(f"Unknown table: {table}")


def put(table: str, doc_id: str, created_at: str, doc: dict[str, Any]) -> None:
    _check(table)
    with _conn() as conn:
        conn.execute(
            f"INSERT INTO {table} (id, created_at, doc) VALUES (?, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, created_at = excluded.created_at",
            (doc_id, created_at, json.dumps(doc, ensure_ascii=False)),
        )


def get(table: str, doc_id: str) -> dict[str, Any] | None:
    _check(table)
    with _conn() as conn:
        row = conn.execute(f"SELECT doc FROM {table} WHERE id = ?", (doc_id,)).fetchone()
    return json.loads(row[0]) if row else None


def find(table: str, *, limit: int | None = None, **filters: Any) -> list[dict[str, Any]]:
    """Documents whose top-level fields equal the filters (a tuple/list value means «any of»), newest first."""
    _check(table)
    where: list[str] = []
    params: list[Any] = []
    for key, value in filters.items():
        if not _FIELD.match(key):
            raise ValueError(f"Bad filter field: {key}")
        expr = f"json_extract(doc, '$.{key}')"  # same text as the expression indexes, so they are used
        if isinstance(value, tuple | list):
            if not value:
                return []
            where.append(f"{expr} IN ({', '.join('?' * len(value))})")
            params.extend(value)
        else:
            where.append(f"{expr} = ?")
            params.append(value)
    sql = f"SELECT doc FROM {table}"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY created_at DESC, id DESC"
    if limit is not None:
        sql += " LIMIT ?"
        params.append(limit)
    with _conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    return [json.loads(r[0]) for r in rows]


def all_docs(table: str) -> list[dict[str, Any]]:
    return find(table)


# --- event journal -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Event:
    seq: int
    at: str
    kind: str
    client_id: str | None
    transfer_id: str | None
    data: dict[str, Any]


def append_event(
    kind: str, at: str, data: dict[str, Any], *, client_id: str | None = None, transfer_id: str | None = None
) -> int:
    """Record a state change. Inside `tx()` it commits (or rolls back) together with the change itself."""
    with _conn() as conn:
        cur = conn.execute(
            "INSERT INTO events (at, kind, client_id, transfer_id, doc) VALUES (?, ?, ?, ?, ?)",
            (at, kind, client_id, transfer_id, json.dumps(data, ensure_ascii=False)),
        )
    return int(cur.lastrowid or 0)


def events_after(seq: int, limit: int = 200) -> list[Event]:
    with _conn() as conn:
        rows = conn.execute(
            "SELECT seq, at, kind, client_id, transfer_id, doc FROM events WHERE seq > ? ORDER BY seq LIMIT ?",
            (seq, limit),
        ).fetchall()
    return [Event(r[0], r[1], r[2], r[3], r[4], json.loads(r[5])) for r in rows]


def last_event_seq() -> int:
    with _conn() as conn:
        row = conn.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()
    return int(row[0])


def wipe() -> None:
    with _conn() as conn:
        for table in (*TABLES, "events"):
            conn.execute(f"DELETE FROM {table}")

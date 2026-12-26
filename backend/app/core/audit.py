from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session


_reference: ContextVar[str | None] = ContextVar("audit_reference", default=None)


@contextmanager
def audit_reference(reference: str) -> Iterator[None]:
    """Mọi nhật ký ghi trong khối này kèm mã tham chiếu, kể cả nhật ký do service khác ghi."""
    token = _reference.set(reference)
    try:
        yield
    finally:
        _reference.reset(token)


def write_audit_log(
    db: Session,
    *,
    actor_id: uuid.UUID | None,
    action: str,
    entity: str,
    entity_id: uuid.UUID | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    reason: str | None = None,
    reference: str | None = None,
) -> uuid.UUID:
    log_id = uuid.uuid4()
    db.execute(
        text(
            """
            INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, before, after, reason, reference)
            VALUES (:id, :actor_id, :action, :entity, :entity_id,
                    CAST(:before AS jsonb), CAST(:after AS jsonb), :reason, :reference)
            """
        ),
        {
            "id": log_id,
            "actor_id": actor_id,
            "action": action,
            "entity": entity,
            "entity_id": entity_id,
            "before": json.dumps(before, default=str) if before is not None else None,
            "after": json.dumps(after, default=str) if after is not None else None,
            "reason": reason,
            "reference": reference or _reference.get(),
        },
    )
    return log_id

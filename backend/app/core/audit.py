from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session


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
            "reference": reference,
        },
    )
    return log_id

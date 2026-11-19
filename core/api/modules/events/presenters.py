"""Response shape of GET /events."""

from typing import Any

from modules.events.models import Outbox


def event_json(row: Outbox) -> dict[str, Any]:
    return {
        **row.payload,
        "delivery": {
            "publishedAt": row.published_at.isoformat() if row.published_at else None,
            "attempts": row.attempts,
            "lastError": row.last_error,
        },
    }


def events_json(rows: list[Outbox]) -> list[dict[str, Any]]:
    return [event_json(row) for row in rows]

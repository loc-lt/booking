"""Response shapes of the credits module, named exactly like contracts/openapi.yaml."""

from typing import Any
from uuid import UUID

from modules.credits.models import CreditEntry


def balance_json(member_id: UUID, balance: int) -> dict[str, Any]:
    return {"memberId": str(member_id), "balance": balance}


def entry_json(entry: CreditEntry) -> dict[str, Any]:
    return {
        "id": str(entry.id),
        "memberId": str(entry.membership_id),
        "kind": entry.kind.lower(),
        "credits": entry.delta,
        "balanceAfter": entry.balance_after,
        "bookingId": str(entry.booking_id) if entry.booking_id else None,
        "note": entry.note,
        "createdBy": str(entry.created_by_membership_id)
        if entry.created_by_membership_id
        else None,
        "createdAt": entry.created_at.isoformat(),
    }


def present_entries(rows: list[CreditEntry]) -> list[dict[str, Any]]:
    return [entry_json(e) for e in rows]


def grant_json(entry: CreditEntry, balance: int) -> dict[str, Any]:
    return {"entry": entry_json(entry), "balance": balance}

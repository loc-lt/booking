"""Public interface of the credits module (D-007): prepaid balances.

A credit is a prepaid unit (a session, an hour, a pass) a member buys in advance and spends
when booking. The `credits` payment mode of a resource type debits the balance at the booking
(modules/booking/service.py calls debit()); a cancelled or rejected booking gives credits back
(modules/payments/service.py calls refund()). Every change is one ledger row, one balance
update and one event, in the caller's transaction. The balance never goes below zero: the
database refuses it, and every change takes the balance row's lock first so two bookings
cannot both spend the last credit.
"""

from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import QuerySet

from kernel import permissions as perms
from kernel.access import Access, require_perm, require_somewhere
from kernel.errors import BookingDenied, ValidationFailed
from modules.credits.models import CreditBalance, CreditEntry, EntryKind
from modules.events import service as events
from modules.users import service as users

INSUFFICIENT = "credits.balance"


class _Short(Exception):
    def __init__(self, needed: int, has: int) -> None:
        super().__init__(f"needs {needed}, has {has}")
        self.needed, self.has = needed, has


def balance_of(*, membership_id: UUID) -> int:
    row = CreditBalance.objects.filter(membership_id=membership_id).first()
    return row.balance if row else 0


def short_reason(needed: int, has: int) -> dict[str, str]:
    """The BOOKING_DENIED reason for a booking the balance cannot pay."""
    return {
        "ruleId": INSUFFICIENT,
        "message": f"Not enough credits: this booking costs {needed}, the balance is {has}.",
    }


def _apply(
    *,
    tenant_id: UUID,
    membership_id: UUID,
    delta: int,
    kind: str,
    booking_id: UUID | None = None,
    note: str | None = None,
    by_membership_id: UUID | None = None,
) -> tuple[CreditEntry, CreditBalance]:
    balance, _ = CreditBalance.objects.select_for_update().get_or_create(
        tenant_id=tenant_id, membership_id=membership_id, defaults={"balance": 0}
    )
    after = balance.balance + delta
    if after < 0:
        raise _Short(-delta, balance.balance)
    balance.balance = after
    balance.save(update_fields=["balance", "updated_at"])
    entry = CreditEntry.objects.create(
        tenant_id=tenant_id,
        membership_id=membership_id,
        delta=delta,
        balance_after=after,
        kind=kind,
        booking_id=booking_id,
        note=note,
        created_by_membership_id=by_membership_id,
    )
    return entry, balance


_EVENTS = {
    EntryKind.PURCHASE: "credits.purchased",
    EntryKind.GRANT: "credits.adjusted",
    EntryKind.ADJUSTMENT: "credits.adjusted",
    EntryKind.CONSUMED: "credits.consumed",
    EntryKind.REFUND: "credits.refunded",
}


def _emit(entry: CreditEntry, balance: CreditBalance, actor: dict[str, str]) -> None:
    data: dict[str, Any] = {
        "membershipId": str(entry.membership_id),
        "credits": abs(entry.delta),
        "balance": balance.balance,
        "kind": entry.kind.lower(),
    }
    if entry.booking_id:
        data["bookingId"] = str(entry.booking_id)
    events.emit_event(
        tenant_id=entry.tenant_id,
        name=_EVENTS[entry.kind],
        subject_type="credit_balance",
        subject_id=balance.id,
        actor=actor,
        changes={"balance": {"from": balance.balance - entry.delta, "to": balance.balance}},
        data=data,
    )


# ---------- what the booking pipeline and payments call ----------


@transaction.atomic
def debit(
    *, tenant_id: UUID, membership_id: UUID, credits: int, booking_id: UUID, by_membership_id: UUID
) -> CreditEntry:
    """Spend credits on a booking. Not enough: BOOKING_DENIED `credits.balance`."""
    try:
        entry, balance = _apply(
            tenant_id=tenant_id,
            membership_id=membership_id,
            delta=-credits,
            kind=EntryKind.CONSUMED,
            booking_id=booking_id,
            by_membership_id=by_membership_id,
        )
    except _Short as short:
        raise BookingDenied([short_reason(short.needed, short.has)]) from None
    _emit(entry, balance, events.user_actor(by_membership_id))
    return entry


@transaction.atomic
def refund(
    *,
    tenant_id: UUID,
    membership_id: UUID,
    credits: int,
    booking_id: UUID,
    by_membership_id: UUID | None,
) -> CreditEntry:
    """Give credits back after a cancellation or a rejection."""
    entry, balance = _apply(
        tenant_id=tenant_id,
        membership_id=membership_id,
        delta=credits,
        kind=EntryKind.REFUND,
        booking_id=booking_id,
        by_membership_id=by_membership_id,
    )
    actor = events.user_actor(by_membership_id) if by_membership_id else events.SYSTEM
    _emit(entry, balance, actor)
    return entry


# ---------- what the credit endpoints call ----------


@transaction.atomic
def add_credits(
    *, access: Access, member_id: UUID, credits: int, kind: str, note: str | None
) -> tuple[CreditEntry, int]:
    """A member bought a package, was given credits, or an admin corrected the balance
    (`adjustment` may be negative). Needs credit.manage."""
    require_perm(access, perms.CREDIT_MANAGE)
    if not users.membership_exists(tenant_id=access.tenant_id, membership_id=member_id):
        raise ValidationFailed.one("memberId", "No active member with this id.")
    kind_value = EntryKind(kind.upper())
    if kind_value != EntryKind.ADJUSTMENT and credits <= 0:
        raise ValidationFailed.one("credits", "Use a whole number above 0.")
    try:
        entry, balance = _apply(
            tenant_id=access.tenant_id,
            membership_id=member_id,
            delta=credits,
            kind=kind_value,
            note=note,
            by_membership_id=access.membership_id,
        )
    except _Short as short:
        raise ValidationFailed.one(
            "credits", f"The balance is {short.has}; it cannot go below 0."
        ) from None
    _emit(entry, balance, events.user_actor(access.membership_id))
    return entry, balance.balance


def _member_scope(access: Access, member_id: UUID | None) -> UUID:
    """Members read their own balance; reading someone else's needs credit.read."""
    target = member_id or access.membership_id
    if target != access.membership_id:
        require_somewhere(access, perms.CREDIT_READ)
    return target


def get_balance(*, access: Access, member_id: UUID | None) -> tuple[UUID, int]:
    target = _member_scope(access, member_id)
    return target, balance_of(membership_id=target)


def list_entries(*, access: Access, member_id: UUID | None) -> QuerySet[CreditEntry]:
    return CreditEntry.objects.filter(membership_id=_member_scope(access, member_id))

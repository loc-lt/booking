from django.db import models
from django.db.models import Q

from kernel.models import TenantModel


class CreditBalance(TenantModel):
    """What one member can still spend, in credits (a session, an hour, a pass: the unit is
    the tenant's own choice). One row per member; the ledger below explains every change."""

    membership = models.ForeignKey("users.Membership", on_delete=models.PROTECT, related_name="+")
    balance = models.IntegerField(default=0)

    class Meta:
        db_table = "credit_balances"
        constraints = [
            models.UniqueConstraint(fields=["tenant", "membership"], name="credit_balances_member"),
            models.UniqueConstraint(fields=["tenant", "id"], name="credit_balances_tenant_id"),
            models.CheckConstraint(
                condition=Q(balance__gte=0), name="credit_balances_not_negative"
            ),
        ]


class EntryKind(models.TextChoices):
    PURCHASE = "PURCHASE"  # the member bought a package (the product took the money)
    GRANT = "GRANT"  # given for free
    ADJUSTMENT = "ADJUSTMENT"  # a correction, may be negative
    CONSUMED = "CONSUMED"  # a booking spent credits
    REFUND = "REFUND"  # a cancelled or rejected booking gave credits back


class CreditEntry(TenantModel):
    """One line of the ledger. Insert only: never updated, never deleted."""

    membership = models.ForeignKey("users.Membership", on_delete=models.PROTECT, related_name="+")
    delta = models.IntegerField()
    balance_after = models.IntegerField()
    kind = models.TextField(choices=EntryKind.choices)
    booking_id = models.UUIDField(null=True, blank=True)
    note = models.TextField(null=True, blank=True)
    created_by_membership_id = models.UUIDField(null=True, blank=True)

    class Meta:
        db_table = "credit_entries"
        constraints = [
            models.CheckConstraint(condition=~Q(delta=0), name="credit_entries_delta"),
        ]
        indexes = [
            models.Index(fields=["tenant", "membership", "id"], name="credit_entries_member")
        ]

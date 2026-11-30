"""Public interface of the booking module: the pipeline and the lifecycle actions.

create_booking() runs the seven fixed steps of docs/domain/booking.md:
  1 validate request   2 availability   3-5 rules and the type's limits   6 price
  7 save and start the lifecycle
Rules run in one pass (docs/domain/rules.md): a deny stops the booking; require_approval and
require_payment add to what the resource type's flowConfig already asks for.
Steps 1-6 only decide (evaluate(), also used by preview_booking() as a dry run); only
step 7 writes.
"""

import json
import secrets
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Count, Min, Q, QuerySet
from django.utils import timezone

from kernel import permissions as perms
from kernel.access import Access, require_perm
from kernel.db import DEADLOCK_DETECTED, sqlstate, violated_constraint
from kernel.errors import (
    BookingDenied,
    Forbidden,
    InvalidTransition,
    NotFound,
    SlotTaken,
    StaleVersion,
    ValidationFailed,
)
from kernel.models import ActorKind, TransitionLog
from kernel.tenant_context import activate_tenant
from kernel.uuid7 import uuid7
from modules.availability import service as availability
from modules.booking import checkin_token, recurrence
from modules.booking import lifecycle as lc
from modules.booking.lifecycle import Actor, Applied, transition
from modules.booking.models import (
    OPEN_STATUSES,
    AllocationEffect,
    Booking,
    BookingAllocation,
    BookingChannel,
)
from modules.booking.models import BookingStatus as S
from modules.config import service as config
from modules.credits import service as credits
from modules.payments import service as payments
from modules.resources import service as resources
from modules.rules import service as rules
from modules.tenancy import service as tenancy
from modules.users import service as users

_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
# Bookings that count towards quotas: everything except the ones that never happened.
_COUNTED = (*OPEN_STATUSES, S.COMPLETED, S.NO_SHOW)


def _public_code() -> str:
    return "BK-" + "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))


def _buffers(body: dict[str, Any]) -> tuple[timedelta, timedelta]:
    return (
        timedelta(seconds=body.get("buffer_before_seconds", 0)),
        timedelta(seconds=body.get("buffer_after_seconds", 0)),
    )


def _user_actor(access: Access, *, privileged: bool = False) -> Actor:
    return Actor(kind=ActorKind.USER, membership_id=access.membership_id, privileged=privileged)


# ---------- the pipeline ----------


@dataclass(frozen=True, slots=True)
class BookingRequest:
    resource_id: UUID
    start: datetime
    end: datetime
    custom_field_values: dict[str, Any]
    member_id: UUID | None = None
    extras: list[dict[str, Any]] = field(default_factory=list)
    expected_total_minor: int | None = None
    expected_form_version_id: UUID | None = None
    check_form_version: bool = False


def usage_of(*, member_id: UUID, start: datetime, tz: ZoneInfo) -> dict[str, dict[str, int]]:
    """What the member already has on the booking's local day and ISO week (rule context
    `usage`, used by quota rules)."""
    local = start.astimezone(tz)
    day = local.date()
    week_start = day - timedelta(days=day.weekday())
    week_end = week_start + timedelta(days=7)
    rows = Booking.objects.filter(
        booker_membership_id=member_id,
        status__in=_COUNTED,
        local_date__gte=week_start,
        local_date__lt=week_end,
    ).values_list("local_date", "start_at", "end_at")
    out = {"day": {"bookings": 0, "minutes": 0}, "week": {"bookings": 0, "minutes": 0}}
    for local_date, s, e in rows:
        minutes = int((e - s).total_seconds() // 60)
        out["week"]["bookings"] += 1
        out["week"]["minutes"] += minutes
        if local_date == day:
            out["day"]["bookings"] += 1
            out["day"]["minutes"] += minutes
    return out


def _rule_context(
    *,
    req: BookingRequest,
    resource: Any,
    resource_type_key: str,
    member_id: UUID,
    roles: list[str],
    tz: ZoneInfo,
    now: datetime,
) -> dict[str, Any]:
    """The fixed rule context (docs/domain/rules.md): booking, resource, user, time, usage.
    `user.roles` holds the member's role codes in this tenant."""
    local_start = req.start.astimezone(tz)
    return {
        "booking": {
            "start": req.start.isoformat(),
            "end": req.end.isoformat(),
            "durationMinutes": int((req.end - req.start).total_seconds() // 60),
            "startsInDays": (local_start.date() - now.astimezone(tz).date()).days,
            "startsInMinutes": int((req.start - now).total_seconds() // 60),
            "startHour": local_start.hour,
            "customFieldValues": req.custom_field_values,
        },
        "resource": {
            "id": str(resource.id),
            "type": resource_type_key,
            "typeId": str(resource.resource_type_id),
            "siteId": str(resource.location_id),
            "customFieldValues": resource.attributes,
        },
        "user": {"id": str(member_id), "roles": roles},
        "time": {
            "now": now.isoformat(),
            "weekday": local_start.weekday(),
            "hour": local_start.hour,
            "minute": local_start.minute,
        },
        "usage": usage_of(member_id=member_id, start=req.start, tz=tz),
    }


def _policy_limits(
    req: BookingRequest, body: dict[str, Any], now: datetime
) -> list[dict[str, str]]:
    """Step 4 from the resource type's policy. ruleId names the setting that said no."""
    reasons: list[dict[str, str]] = []
    duration = (req.end - req.start).total_seconds()
    if req.start < now + timedelta(seconds=body["lead_time_min_seconds"]):
        reasons.append(
            {"ruleId": "policy.lead_time_min_seconds", "message": "This start time is too soon."}
        )
    if req.start > now + timedelta(days=body["booking_window_days"]):
        reasons.append(
            {
                "ruleId": "policy.booking_window_days",
                "message": f"Bookings open {body['booking_window_days']} days ahead.",
            }
        )
    if duration < body["min_duration_seconds"]:
        reasons.append(
            {
                "ruleId": "policy.min_duration_seconds",
                "message": f"At least {body['min_duration_seconds'] // 60} minutes.",
            }
        )
    if duration > body["max_duration_seconds"]:
        reasons.append(
            {
                "ruleId": "policy.max_duration_seconds",
                "message": f"At most {body['max_duration_seconds'] // 60} minutes.",
            }
        )
    return reasons


def _check_slot_alignment(req: BookingRequest, slot_minutes: int | None, tz: ZoneInfo) -> None:
    if not slot_minutes:
        return
    local = req.start.astimezone(tz)
    minutes = local.hour * 60 + local.minute
    if local.second or local.microsecond or minutes % slot_minutes:
        raise ValidationFailed.one("start", f"Must start on a {slot_minutes}-minute boundary.")
    if (req.end - req.start).total_seconds() % (slot_minutes * 60):
        raise ValidationFailed.one("end", f"Length must be a multiple of {slot_minutes} minutes.")


def _referenced_resources(
    resource: Any, fields: list[dict[str, Any]], values: dict[str, Any]
) -> list[Any]:
    """The `mustBeAvailable` references of a booking, other than the booked resource itself."""
    ids = config.must_be_available_ids(fields=fields, values=values)
    return [resources.get_resource(rid) for rid in ids if rid != resource.id]


def _unavailable_references(referenced: list[Any], req: BookingRequest) -> list[dict[str, str]]:
    """Step 2 for each referenced resource: active, its site open, inside its own hours and
    not blocked by an exception, the same way the primary resource is checked."""
    reasons = []
    for ref in referenced:
        open_now = resources.is_active(ref) and resources.is_open_for_bookings(ref.location)
        if open_now:
            open_now = availability.is_open(
                resource=availability.ResourceRef(
                    id=ref.id, location_id=ref.location_id, resource_type_id=ref.resource_type_id
                ),
                timezone_name=ref.location.timezone,
                start=req.start,
                end=req.end,
            )
        if not open_now:
            reasons.append(
                {
                    "ruleId": "availability.reference",
                    "message": f"{ref.name} is not available at this time.",
                }
            )
    return reasons


@dataclass(slots=True)
class Evaluation:
    """Everything steps 1-6 decided. `denied` set means the pipeline stopped there."""

    resource: Any
    member_id: UUID
    tz: ZoneInfo
    policy: Any
    schema_id: UUID | None
    rule_set_version: int
    form_version_id: UUID | None = None
    needs_approval: bool = False
    rule_requires_payment: bool = False
    rule_price: dict[str, Any] | None = None
    amount_minor: int = 0
    price_breakdown: dict[str, Any] = field(default_factory=dict)
    currency: str = "VND"
    extras: list[dict[str, Any]] = field(default_factory=list)
    equipment: list[Any] = field(default_factory=list)
    denied: list[dict[str, str]] | None = None
    trace: list[dict[str, Any]] = field(default_factory=list)
    # Resources a `mustBeAvailable` reference field points at (a provider, a trainer): they
    # are checked in step 2 and held with the booking (D-010).
    referenced: list[Any] = field(default_factory=list)

    @property
    def applied(self) -> Applied:
        return Applied(
            version=self.policy.version,
            body=self.policy.body,
            rule_set_version=self.rule_set_version,
            needs_approval=self.needs_approval,
            trace=tuple(self.trace),
        )

    @property
    def requires_payment(self) -> bool:
        return payments.payment_required(
            policy_body=self.policy.body,
            amount_minor=self.amount_minor,
            rule_requires=self.rule_requires_payment,
        )

    @property
    def uses_credits(self) -> bool:
        return payments.pays_with_credits(
            policy_body=self.policy.body, amount_minor=self.amount_minor
        )

    @property
    def timing(self) -> str | None:
        """When money is taken: upfront, confirm, complete, or None (free, or credits)."""
        if not self.requires_payment:
            return None
        return payments.payment_timing(
            policy_body=self.policy.body, rule_requires=self.rule_requires_payment
        )

    @property
    def first_status(self) -> str:
        """upfront holds the slot for payment first; confirm asks the approver first and only
        then starts the hold; complete and credits never wait for money at submit."""
        if self.timing == "upfront" or (self.timing == "confirm" and not self.needs_approval):
            return S.AWAITING_PAYMENT
        return S.PENDING_APPROVAL if self.needs_approval else S.CONFIRMED


def evaluate(*, access: Access, req: BookingRequest, now: datetime) -> Evaluation:
    """Pipeline steps 1-6. Raises ValidationFailed/Forbidden for bad input; a rule or
    setting saying no is returned in `denied`, not raised, so preview can show it."""
    resource = resources.get_resource(req.resource_id)
    location = resource.location
    resource_type = resource.resource_type
    tz = ZoneInfo(location.timezone)

    # Who is it for?
    member_id = req.member_id or access.membership_id
    if member_id != access.membership_id:
        require_perm(access, perms.BOOKING_CREATE_FOR_OTHERS, location.id)
        if not users.membership_exists(tenant_id=access.tenant_id, membership_id=member_id):
            raise ValidationFailed.one("memberId", "No active member with this id.")
    else:
        require_perm(access, perms.BOOKING_CREATE, location.id)

    # 1. Validate the request.
    if req.end <= req.start:
        raise ValidationFailed.one("end", "Must be after start.")
    _check_slot_alignment(req, resource_type.slot_minutes, tz)
    form = resources.resolved_booking_form(resource)
    if (
        req.check_form_version
        and (str(req.expected_form_version_id) if req.expected_form_version_id else None)
        != form["versionId"]
    ):
        raise StaleVersion("The booking form changed. Reload the form and review your answers.")
    references = config.validate_booking_questions(form, req.custom_field_values)
    schema_id = form["versionId"] if form["origin"] == "legacy" else None
    form_version_id = form["versionId"] if form["formId"] else None
    resources.check_references(references, req.custom_field_values)
    policy = config.get_policy(resource_type.current_policy_version_id)
    body = policy.body
    rule_list, rule_set_version = rules.published_rules(
        location_id=location.id, resource_type_id=resource_type.id, resource_id=resource.id
    )
    ev = Evaluation(
        resource=resource,
        member_id=member_id,
        tz=tz,
        policy=policy,
        schema_id=schema_id,
        form_version_id=form_version_id,
        rule_set_version=rule_set_version,
        currency=tenancy.tenant_currency(access.tenant_id),
    )

    ev.extras, ev.equipment = resources.selected_extras(
        resource=resource, selections=req.extras, currency=ev.currency
    )
    for target in ev.equipment:
        if not resources.is_active(target) or not availability.is_open(
            resource=availability.ResourceRef(id=target.id, location_id=target.location_id),
            timezone_name=target.location.timezone,
            start=req.start,
            end=req.end,
        ):
            ev.denied = [
                {
                    "ruleId": "extras.availability",
                    "message": f"{target.name} is unavailable at this time.",
                }
            ]
            return ev

    # 2. Availability: status, open hours and blackouts. Overlaps are refused by the database.
    if not (resources.is_active(resource) and resources.is_open_for_bookings(location)):
        ev.denied = [{"ruleId": "resource.status", "message": "Not bookable right now."}]
        return ev
    ref = availability.ResourceRef(
        id=resource.id, location_id=location.id, resource_type_id=resource_type.id
    )
    if not availability.is_open(
        resource=ref, timezone_name=location.timezone, start=req.start, end=req.end
    ):
        ev.denied = [{"ruleId": "availability.hours", "message": "Closed at this time."}]
        return ev
    ev.referenced = _referenced_resources(resource, form["fields"], req.custom_field_values)
    unavailable = _unavailable_references(ev.referenced, req)
    if unavailable:
        ev.denied = unavailable
        return ev

    # 3-5. Rules, one pass, plus the resource type's own limits.
    ctx = _rule_context(
        req=req,
        resource=resource,
        resource_type_key=resource_type.code,
        member_id=member_id,
        roles=users.role_codes_of(membership_id=member_id),
        tz=tz,
        now=now,
    )
    decision = rules.decide(rule_list, ctx)
    ev.trace += decision.trace
    reasons = _policy_limits(req, body, now) + decision.denied
    if reasons:
        ev.denied = reasons
        return ev
    ev.needs_approval = bool(body["requires_approval"] or decision.require_approval)
    ev.rule_requires_payment = decision.require_payment
    if decision.price_rule is not None:
        ev.rule_price = {**(decision.price_rule.price or {}), "ruleId": decision.price_rule.id}

    # 6. Price (a matching set_price rule wins over the type's own price), and, in credits
    # mode, whether the member's balance can pay it.
    minutes = int((req.end - req.start).total_seconds() // 60)
    ev.amount_minor, ev.price_breakdown = payments.quote(
        policy_body=body,
        minutes=minutes,
        rule_requires=ev.rule_requires_payment,
        rule_price=ev.rule_price,
    )
    extra_total = sum(extra["amountMinor"] for extra in ev.extras)
    ev.amount_minor += extra_total
    ev.price_breakdown["extras"] = ev.extras
    if ev.uses_credits:
        ev.currency = payments.CREDITS_CURRENCY
        has = credits.balance_of(membership_id=member_id)
        if has < ev.amount_minor:
            ev.denied = [credits.short_reason(ev.amount_minor, has)]
    return ev


@transaction.atomic
def create_booking(
    *,
    access: Access,
    req: BookingRequest,
    channel: str = BookingChannel.WEB,
    series_id: UUID | None = None,
) -> Booking:
    resources.lock_booking_resources(req.resource_id, req.extras)
    now = timezone.now()
    ev = evaluate(access=access, req=req, now=now)
    if ev.denied:
        raise BookingDenied(ev.denied)
    if req.expected_total_minor is not None and req.expected_total_minor != ev.amount_minor:
        raise ValidationFailed.one(
            "expectedTotalMinor", "The price changed. Review the booking again."
        )
    resource = ev.resource
    resource_type = resource.resource_type

    # 7. Save. The allocation goes first: if the slot is taken, nothing else is written.
    on_behalf = ev.member_id != access.membership_id
    booking = Booking(
        tenant_id=access.tenant_id,
        public_code=_public_code(),
        location_id=resource.location_id,
        resource_id=resource.id,
        resource_type_id=resource_type.id,
        booking_mode=resource_type.booking_mode,
        booker_membership_id=ev.member_id,
        created_by_membership_id=access.membership_id if on_behalf else None,
        channel=BookingChannel.OPERATOR if on_behalf else channel,
        status=None,
        series_id=series_id,
        start_at=req.start,
        end_at=req.end,
        local_date=req.start.astimezone(ev.tz).date(),
        policy_version_id=ev.policy.id,
        schema_id=ev.schema_id,
        form_version_id=ev.form_version_id,
        attributes=req.custom_field_values,
        extras=ev.extras,
        amount_minor=ev.amount_minor,
        currency=ev.currency,
        price_breakdown=ev.price_breakdown,
    )
    try:
        with transaction.atomic():
            holds = [resource, *ev.equipment, *ev.referenced]
            equipment_ids = {item.id for item in ev.equipment}
            for target in sorted(holds, key=lambda target: str(target.id)):
                target_policy = (
                    config.get_policy(target.resource_type.current_policy_version_id)
                    if target.id in equipment_ids
                    else ev.policy
                )
                target_before, target_after = _buffers(target_policy.body)
                BookingAllocation.objects.create(
                    tenant_id=access.tenant_id,
                    booking_id=booking.id,
                    resource_id=target.id,
                    booking_mode=target.resource_type.booking_mode,
                    during=(req.start - target_before, req.end + target_after),
                    effect=AllocationEffect.HOLD,
                )
    except (IntegrityError, OperationalError) as exc:
        # Two racing inserts can each wait on the other's row while checking the exclusion
        # constraint; PostgreSQL then aborts one with a deadlock. Both mean "slot taken".
        if (
            violated_constraint(exc) == "allocations_no_overlap"
            or sqlstate(exc) == DEADLOCK_DETECTED
        ):
            raise SlotTaken("Someone else holds this slot.") from None
        raise

    applied = ev.applied
    actor = _user_actor(access)
    move = {
        S.AWAITING_PAYMENT: "require_payment",
        S.PENDING_APPROVAL: "require_approval",
        S.CONFIRMED: "confirm",
    }[ev.first_status]
    transition(booking, move, actor=actor, applied=applied)
    if ev.uses_credits:
        payments.pay_with_credits(
            tenant_id=access.tenant_id,
            booking_id=booking.id,
            member_id=ev.member_id,
            credits_needed=ev.amount_minor,
            by_membership_id=access.membership_id,
        )
    else:
        holding = ev.first_status == S.AWAITING_PAYMENT
        payments.start_payment(
            tenant_id=access.tenant_id,
            booking_id=booking.id,
            amount_minor=ev.amount_minor,
            currency=ev.currency,
            required=ev.requires_payment,
            expires_at=now + timedelta(seconds=ev.policy.body["hold_ttl_seconds"])
            if holding
            else None,
            deferred=ev.timing == "confirm" and ev.first_status == S.PENDING_APPROVAL,
        )
    return booking


def preview_booking(*, access: Access, req: BookingRequest) -> dict[str, Any]:
    """Dry run of steps 1-6 plus a (non-binding) look at the slot: "would this be allowed?".
    Saves nothing. Bad input still fails with VALIDATION_FAILED."""
    now = timezone.now()
    ev = evaluate(access=access, req=req, now=now)
    busy = False
    equipment_ids = {item.id for item in ev.equipment}
    for target in [ev.resource, *ev.equipment, *ev.referenced]:
        target_policy = (
            config.get_policy(target.resource_type.current_policy_version_id)
            if target.id in equipment_ids
            else ev.policy
        )
        before, after = _buffers(target_policy.body)
        busy = busy or bool(
            busy_intervals(resource_ids=[target.id], start=req.start - before, end=req.end + after)[
                target.id
            ]
        )
    flow = config.flow_config_from_body(ev.policy.body)
    return {
        "extras": ev.extras,
        "allowed": ev.denied is None and not busy,
        "status": None if ev.denied else ev.first_status,
        "reasons": ev.denied or [],
        "slotFree": not busy,
        "price": {
            "amountMinor": ev.amount_minor,
            "currency": ev.currency,
            "breakdown": ev.price_breakdown,
        },
        "appliedConfig": {
            "flowConfigVersion": ev.policy.version,
            "ruleSetVersion": ev.rule_set_version,
            **flow,
        },
        "trace": ev.trace,
    }


# ---------- reading ----------


def visible_bookings(access: Access) -> QuerySet[Booking]:
    """Members see their own bookings; staff also see bookings at their locations."""
    scopes = access.locations_for(perms.BOOKING_READ_ALL)
    own = Q(booker_membership_id=access.membership_id)
    if None in scopes:
        return Booking.objects.all()
    if scopes:
        return Booking.objects.filter(own | Q(location_id__in=[s for s in scopes if s]))
    if access.can(perms.BOOKING_READ_OWN):
        return Booking.objects.filter(own)
    return Booking.objects.none()


def list_bookings(*, access: Access, filters: dict[str, Any]) -> QuerySet[Booking]:
    qs = visible_bookings(access)
    for key, column in (
        ("resource_id", "allocations__resource_id"),
        ("resource_type_id", "resource_type_id"),
        ("site_id", "location_id"),
        ("member_id", "booker_membership_id"),
        ("status", "status"),
        ("series_id", "series_id"),
    ):
        if filters.get(key):
            qs = qs.filter(**{column: filters[key]})
    if filters.get("from"):
        qs = qs.filter(end_at__gt=filters["from"])
    if filters.get("to"):
        qs = qs.filter(start_at__lt=filters["to"])
    return qs.distinct()


def get_booking(*, access: Access, booking_id: UUID, for_update: bool = False) -> Booking:
    qs = visible_bookings(access)
    if for_update:
        qs = qs.select_for_update()
    booking = qs.filter(id=booking_id).first()
    if booking is None:
        raise NotFound("No booking with this id.")
    return booking


@dataclass(frozen=True, slots=True)
class BookingView:
    row: Booking
    applied: Applied
    timezone: str
    history: list[TransitionLog]
    payment: Any = None


def _applied_from(policy: Any, first: TransitionLog | None) -> Applied:
    record = (first.rule_versions or [{}])[0] if first else {}
    return Applied(
        version=policy.version,
        body=policy.body,
        rule_set_version=int(record.get("ruleSet", 0)),
        needs_approval=bool(record.get("needsApproval", policy.body.get("requires_approval"))),
        trace=tuple(record.get("trace", [])),
    )


def describe(rows: list[Booking]) -> list[BookingView]:
    """Gather what the contract's Booking needs: policy, site timezone, history, payment."""
    policies = config.get_policies(list({r.policy_version_id for r in rows}))
    history: dict[UUID, list[TransitionLog]] = {r.id: [] for r in rows}
    for log in TransitionLog.objects.filter(
        object_code="booking", record_id__in=list(history)
    ).order_by("at", "id"):
        history[log.record_id].append(log)
    pays = payments.payments_by_booking([r.id for r in rows])
    zones: dict[UUID, str] = {}
    out = []
    for r in rows:
        if r.location_id not in zones:
            zones[r.location_id] = resources.get_location(r.location_id).timezone
        out.append(
            BookingView(
                row=r,
                applied=_applied_from(
                    policies[r.policy_version_id], history[r.id][0] if history[r.id] else None
                ),
                timezone=zones[r.location_id],
                history=history[r.id],
                payment=pays.get(r.id),
            )
        )
    return out


def busy_intervals(
    *, resource_ids: list[UUID], start: datetime, end: datetime
) -> dict[UUID, list[tuple[datetime, datetime]]]:
    """Open allocations (buffers included) overlapping [start, end), per resource."""
    out: dict[UUID, list[tuple[datetime, datetime]]] = {rid: [] for rid in resource_ids}
    for a in BookingAllocation.objects.filter(
        resource_id__in=resource_ids, closed_at__isnull=True, during__overlap=(start, end)
    ):
        out[a.resource_id].append((a.during.lower, a.during.upper))
    return out


def upcoming_on(
    *, resource_ids: list[UUID], start: datetime | None = None, end: datetime | None = None
) -> list[dict[str, Any]]:
    """Open bookings not yet over on these resources (optionally inside [start, end)), for an
    admin deciding about maintenance or a blackout. Nothing is cancelled automatically."""
    qs = Booking.objects.filter(
        allocations__resource_id__in=resource_ids,
        allocations__closed_at__isnull=True,
        status__in=OPEN_STATUSES,
        end_at__gt=timezone.now(),
    )
    if start and end:
        qs = qs.filter(start_at__lt=end, end_at__gt=start)
    return [
        {
            "id": str(b.id),
            "publicCode": b.public_code,
            "resourceId": str(b.resource_id),
            "memberId": str(b.booker_membership_id),
            "start": b.start_at.isoformat(),
            "end": b.end_at.isoformat(),
            "status": b.status,
        }
        for b in qs.distinct().order_by("start_at")[:200]
    ]


_IMPACT_SCOPE_COLUMN = {
    "siteId": "location_id",
    "resourceTypeId": "resource_type_id",
    "resourceId": "resource_id",
}
IMPACT_LIMIT = 2000


def rule_impact(
    *,
    access: Access,
    scope: dict[str, str],
    consequence: str,
    when: dict[str, Any] | None,
    start: datetime,
    end: datetime,
) -> dict[str, Any]:
    """Run a candidate rule's condition, with the same evaluator and context the booking
    pipeline uses, over the open bookings that overlap [start, end] inside its scope. Saves
    nothing: it only counts."""
    require_perm(access, perms.RULE_READ)
    if end < start:
        raise ValidationFailed.one("to", "Must not be before from.")
    unknown = set(scope) - set(_IMPACT_SCOPE_COLUMN)
    if unknown or len(scope) > 1:
        raise ValidationFailed.one(
            "scope", "Use {} or exactly one of siteId, resourceTypeId, resourceId."
        )
    bookings = Booking.objects.filter(
        status__in=OPEN_STATUSES, start_at__lte=end, end_at__gte=start
    ).select_related("resource__resource_type", "resource__location")
    for key, value in scope.items():
        bookings = bookings.filter(**{_IMPACT_SCOPE_COLUMN[key]: value})
    now = timezone.now()
    in_range, affected = 0, 0
    for b in bookings[:IMPACT_LIMIT]:
        in_range += 1
        tz = ZoneInfo(b.resource.location.timezone)
        ctx = _rule_context(
            req=BookingRequest(
                resource_id=b.resource_id,
                start=b.start_at,
                end=b.end_at,
                custom_field_values=b.attributes,
            ),
            resource=b.resource,
            resource_type_key=b.resource.resource_type.code,
            member_id=b.booker_membership_id,
            roles=users.role_codes_of(membership_id=b.booker_membership_id),
            tz=tz,
            now=now,
        )
        affected += rules.condition_matches(when, ctx)
    return {"bookingsInRange": in_range, "affectedCount": affected, "decision": consequence}


@transaction.atomic
def add_availability_exception(
    *,
    access: Access,
    site_id: UUID | None,
    resource_id: UUID | None,
    resource_type_id: UUID | None = None,
    kind: str,
    start: datetime,
    end: datetime,
    reason_code: str | None,
    note: str | None,
) -> tuple[Any, list[dict[str, Any]]]:
    """Block or open time for a site, one resource type at a site, or one resource. Returns the
    exception and, for a block, the open bookings inside it: they are not cancelled, an admin
    decides."""
    site, covered = resources.exception_scope(
        site_id=site_id, resource_id=resource_id, resource_type_id=resource_type_id
    )
    require_perm(access, perms.AVAILABILITY_MANAGE, site)
    row = availability.add_exception(
        tenant_id=access.tenant_id,
        kind=kind.upper(),
        start=start,
        end=end,
        location_id=site_id,
        resource_id=resource_id,
        resource_type_id=resource_type_id,
        reason_code=reason_code,
        note=note,
        membership_id=access.membership_id,
    )
    affected = upcoming_on(resource_ids=covered, start=start, end=end) if kind == "block" else []
    return row, affected


@transaction.atomic
def delete_availability_exception(*, access: Access, exception_id: UUID) -> None:
    row = availability.get_exception(exception_id)
    site, _ = resources.exception_scope(
        site_id=row.location_id,
        resource_id=row.resource_id,
        resource_type_id=row.resource_type_id,
    )
    require_perm(access, perms.AVAILABILITY_MANAGE, site)
    availability.delete_exception(exception_id)


@transaction.atomic
def move_site(*, access: Access, site_id: UUID, move: str) -> Any:
    """close / reopen. A site cannot close while it has a booking that is upcoming or running."""
    require_perm(access, perms.SITE_MANAGE, site_id)
    if move == "close" and upcoming_on(resource_ids=resources.resource_ids_at(site_id)):
        raise InvalidTransition("The site has upcoming or running bookings; settle them first.")
    return resources.move_location(
        location_id=site_id, move=move, membership_id=access.membership_id
    )


@transaction.atomic
def move_resource(
    *, access: Access, resource_id: UUID, move: str, reason: str | None
) -> tuple[Any, list[dict[str, Any]]]:
    """maintenance / activate / deactivate. Returns the resource and the open bookings still on
    it when it stops being active: nothing is cancelled automatically."""
    current = resources.get_resource(resource_id)
    require_perm(access, perms.RESOURCE_MANAGE, current.location_id)
    row = resources.move_resource(
        resource_id=resource_id, move=move, membership_id=access.membership_id, reason=reason
    )
    affected = [] if resources.is_active(row) else upcoming_on(resource_ids=[row.id])
    return row, affected


# ---------- lifecycle actions ----------


def _applied(booking: Booking) -> Applied:
    first = (
        TransitionLog.objects.filter(object_code="booking", record_id=booking.id)
        .order_by("at", "id")
        .first()
    )
    return _applied_from(config.get_policy(booking.policy_version_id), first)


def _is_own(access: Access, booking: Booking) -> bool:
    return booking.booker_membership_id == access.membership_id


@transaction.atomic
def approve(*, access: Access, booking_id: UUID) -> Booking:
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    require_perm(access, perms.BOOKING_APPROVE, booking.location_id)
    applied, actor = _applied(booking), _user_actor(access, privileged=True)
    if not payments.is_deferred(booking.id):
        return transition(booking, "approve", to=S.CONFIRMED, actor=actor, applied=applied)
    # confirm mode: approved, now the member has the hold's time to pay.
    transition(booking, "approve", to=S.AWAITING_PAYMENT, actor=actor, applied=applied)
    payments.open_session(
        booking_id=booking.id,
        expires_at=timezone.now() + timedelta(seconds=applied.body["hold_ttl_seconds"]),
        membership_id=access.membership_id,
    )
    return booking


@transaction.atomic
def reject(*, access: Access, booking_id: UUID, reason: str) -> Booking:
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    require_perm(access, perms.BOOKING_APPROVE, booking.location_id)
    transition(
        booking,
        "reject",
        actor=_user_actor(access, privileged=True),
        applied=_applied(booking),
        reason_code="rejected_by_approver",
        note=reason,
    )
    # Paid already and then rejected: the member gets everything back.
    payments.expire_pending(booking_id=booking.id, reason="rejected")
    payments.refund_for(
        booking_id=booking.id,
        percent=100,
        reason="rejected",
        membership_id=access.membership_id,
    )
    return booking


def _check_in_perm(access: Access, booking: Booking, *, self_allowed: bool = True) -> None:
    """Members check themselves in (unless the policy leaves it to the front desk); staff with
    check_in_any always can."""
    own = _is_own(access, booking)
    if own and self_allowed and access.can(perms.BOOKING_CHECK_IN_OWN, booking.location_id):
        return
    require_perm(access, perms.BOOKING_CHECK_IN_ANY, booking.location_id)


@transaction.atomic
def check_in(*, access: Access, booking_id: UUID) -> Booking:
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    applied = _applied(booking)
    _check_in_perm(access, booking, self_allowed=applied.body.get("self_checkin_allowed", True))
    return transition(booking, "check_in", actor=_user_actor(access), applied=applied)


@transaction.atomic
def check_out(*, access: Access, booking_id: UUID) -> Booking:
    """Leave early (API_KICH_BAN.md 6.8): checked_in -> completed, the slot is freed now."""
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    _check_in_perm(access, booking)
    return transition(
        booking,
        "complete",
        actor=_user_actor(access),
        applied=_applied(booking),
        reason_code="checked_out",
    )


@transaction.atomic
def complete(*, access: Access, booking_id: UUID) -> Booking:
    """Staff end a stay early: checked_in -> completed. Normally the end-of-slot timer does it."""
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    require_perm(access, perms.BOOKING_CHECK_IN_ANY, booking.location_id)
    return transition(
        booking,
        "complete",
        actor=_user_actor(access, privileged=True),
        applied=_applied(booking),
        reason_code="completed_by_staff",
    )


@transaction.atomic
def mark_no_show(*, access: Access, booking_id: UUID) -> Booking:
    """Staff mark a confirmed booking whose member never came. Normally the no-show timer does
    it; staff may do it once the booking has started."""
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    require_perm(access, perms.BOOKING_CHECK_IN_ANY, booking.location_id)
    return transition(
        booking,
        "no_show",
        actor=_user_actor(access, privileged=True),
        applied=_applied(booking),
        reason_code="no_check_in",
    )


@transaction.atomic
def cancel(*, access: Access, booking_id: UUID) -> Booking:
    """Members cancel their own bookings until the policy deadline. Staff (cancel_any at the
    booking's site) may cancel anyone's booking, also after that deadline.

    Money: an unpaid hold is voided; a paid booking is refunded by the policy's refund
    rules (staff cancellations refund in full)."""
    booking = get_booking(access=access, booking_id=booking_id, for_update=True)
    staff = access.can(perms.BOOKING_CANCEL_ANY, booking.location_id)
    own = _is_own(access, booking)
    if not staff:
        if not own:
            raise Forbidden("You can only cancel your own bookings.")
        require_perm(access, perms.BOOKING_CANCEL_OWN, booking.location_id)
    applied = _applied(booking)
    reason = "cancelled_by_member" if own else "cancelled_by_staff"
    transition(
        booking,
        "cancel",
        actor=_user_actor(access, privileged=staff),
        applied=applied,
        reason_code=reason,
    )
    payments.expire_pending(booking_id=booking.id, reason="cancelled")
    seconds_before = (booking.start_at - timezone.now()).total_seconds()
    percent = 100 if staff and not own else config.refund_percent(applied.body, seconds_before)
    payments.refund_for(
        booking_id=booking.id,
        percent=percent,
        reason=reason,
        membership_id=access.membership_id,
        rule={"secondsBeforeStart": int(seconds_before)},
    )
    return booking


# ---------- payments (the booking side of it) ----------


def _after_paid(booking: Booking, actor: Actor) -> Booking:
    """awaiting_payment -> pending_approval (if the rules wanted approval) or confirmed. In
    confirm mode the approval came first, so paying confirms."""
    applied = _applied(booking)
    review_first = config.payment_mode(applied.body) == "confirm"
    to = S.PENDING_APPROVAL if applied.needs_approval and not review_first else S.CONFIRMED
    return transition(booking, "paid", to=to, actor=actor, applied=applied)


@transaction.atomic
def mark_paid(*, access: Access, payment_id: UUID, method: str, note: str | None) -> Booking:
    payment = payments.get_payment(payment_id)
    booking = get_booking(access=access, booking_id=payment.booking_id, for_update=True)
    require_perm(access, perms.PAYMENT_MARK_PAID, booking.location_id)
    if config.payment_mode(_applied(booking).body) == "complete":
        # Paid during or after use: the booking keeps its status; completing is a separate move.
        if booking.status not in OPEN_STATUSES:
            raise InvalidTransition(f"The booking is {booking.status}.")
        payments.mark_paid(
            payment_id=payment.id, membership_id=access.membership_id, method=method, note=note
        )
        return booking
    if booking.status != S.AWAITING_PAYMENT:
        raise InvalidTransition(f"The booking is {booking.status}, not awaiting payment.")
    payments.mark_paid(
        payment_id=payment.id, membership_id=access.membership_id, method=method, note=note
    )
    return _after_paid(booking, _user_actor(access, privileged=True))


def get_payment_for(*, access: Access, payment_id: UUID) -> Any:
    """A payment its booker may see, or anyone holding payment.read at the booking's site."""
    payment = payments.get_payment(payment_id)
    booking = get_booking(access=access, booking_id=payment.booking_id)
    if booking.booker_membership_id != access.membership_id:
        require_perm(access, perms.PAYMENT_READ, booking.location_id)
    return payment


@transaction.atomic
def mark_refunded(*, access: Access, refund_id: UUID) -> Any:
    refund = payments.get_refund(refund_id)
    booking = get_booking(access=access, booking_id=refund.payment.booking_id)
    require_perm(access, perms.PAYMENT_REFUND, booking.location_id)
    return payments.mark_refunded(refund_id=refund.id, membership_id=access.membership_id)


@transaction.atomic
def apply_payment_webhook(
    *, gateway: str, raw_body: bytes, signature: str, body: dict[str, Any], tenant_id: UUID
) -> payments.WebhookResult:
    """The tenant is already active (from the URL). The gateway is the actor."""
    result = payments.record_webhook(
        tenant_id=tenant_id, gateway=gateway, raw_body=raw_body, signature=signature, body=body
    )
    if result.outcome != "APPLIED" or result.payment is None:
        return result
    actor = Actor(kind=ActorKind.GATEWAY, privileged=True)
    booking = Booking.objects.select_for_update().get(id=result.payment.booking_id)
    if booking.status == S.AWAITING_PAYMENT:
        if result.kind == "payment.succeeded":
            _after_paid(booking, actor)
        elif result.kind == "payment.failed":
            transition(
                booking,
                "payment_failed",
                actor=actor,
                applied=_applied(booking),
                reason_code="payment_failed",
            )
    return result


def receive_payment_webhook(
    *, gateway: str, raw_body: bytes, signature: str, tenant_id: UUID
) -> payments.WebhookResult:
    """A gateway callback: the tenant comes from the callback URL (no JWT, no header), and the
    body must be a JSON object. Everything after that is `apply_payment_webhook`."""
    try:
        tenancy.get_tenant(tenant_id)
    except Exception:
        raise NotFound("Unknown tenant.") from None
    try:
        body = json.loads(raw_body or b"{}")
    except ValueError:
        raise ValidationFailed.one("_", "Body must be JSON.") from None
    if not isinstance(body, dict):
        raise ValidationFailed.one("_", "Body must be a JSON object.")
    activate_tenant(tenant_id)
    return apply_payment_webhook(
        gateway=gateway, raw_body=raw_body, signature=signature, body=body, tenant_id=tenant_id
    )


# ---------- timers (run by the worker as SYSTEM) ----------


def run_timer(*, booking_id: UUID, job_type: str) -> None:
    """Apply a due timer if the booking is still in the status the timer was set for."""
    booking = Booking.objects.select_for_update().filter(id=booking_id).first()
    if booking is None:
        return
    plan = {
        lc.MARK_NO_SHOW: ((S.CONFIRMED,), "no_show", "no_check_in"),
        lc.AUTO_COMPLETE: ((S.CHECKED_IN, S.CONFIRMED), "complete", None),
        lc.APPROVAL_TIMEOUT: ((S.PENDING_APPROVAL,), "reject", "approval_timeout"),
        lc.EXPIRE_HOLD: ((S.AWAITING_PAYMENT,), "expire", "payment_timeout"),
    }
    expected, move, reason = plan[job_type]
    if booking.status not in expected:
        return  # something else already moved it; the timer is moot
    applied = _applied(booking)
    if (
        booking.status == S.CONFIRMED
        and move == "complete"
        and applied.body.get("checkin_required")
    ):
        return  # check-in was required and never happened: MARK_NO_SHOW handles it
    if (
        move == "complete"
        and config.payment_mode(applied.body) == "complete"
        and not payments.is_paid(booking.id)
    ):
        return  # unpaid: the booking stays open until the desk records the payment
    transition(booking, move, actor=Actor.system(), applied=applied, reason_code=reason)
    if job_type == lc.EXPIRE_HOLD:
        payments.expire_pending(booking_id=booking.id, reason="hold_expired")
    if job_type == lc.APPROVAL_TIMEOUT:
        payments.expire_pending(booking_id=booking.id, reason="approval_timeout")
        payments.refund_for(
            booking_id=booking.id, percent=100, reason="approval_timeout", membership_id=None
        )


# ---------- recurring bookings (D-009) ----------


@dataclass(frozen=True, slots=True)
class SeriesRequest:
    """One booking request plus how it repeats: the first occurrence is the request itself."""

    first: BookingRequest
    frequency: str
    interval: int = 1
    count: int | None = None
    until: date | None = None


@dataclass(frozen=True, slots=True)
class SeriesResult:
    series_id: UUID
    created: list[Booking]
    skipped: list[dict[str, Any]]


_SKIPPED_SLOT = [{"ruleId": "slot.taken", "message": "Someone else holds this slot."}]


@transaction.atomic
def create_series(
    *, access: Access, req: SeriesRequest, channel: str = BookingChannel.WEB
) -> SeriesResult:
    """Run every occurrence through the whole pipeline on its own date. An occurrence a rule,
    a blackout or another booking refuses is skipped and reported; the others are kept. If
    none can be booked, the first refusal is the answer."""
    resource = resources.get_resource(req.first.resource_id)
    try:
        slots = recurrence.occurrences(
            start=req.first.start,
            end=req.first.end,
            tz=ZoneInfo(resource.location.timezone),
            frequency=req.frequency,
            interval=req.interval,
            count=req.count,
            until=req.until,
        )
    except recurrence.RecurrenceError as exc:
        raise ValidationFailed.one("recurrence", str(exc)) from None
    series_id = uuid7()
    created: list[Booking] = []
    skipped: list[dict[str, Any]] = []
    failures: list[Exception] = []
    for start, end in slots:
        one = replace(req.first, start=start, end=end)
        try:
            with transaction.atomic():  # a refused occurrence leaves nothing behind
                created.append(
                    create_booking(access=access, req=one, channel=channel, series_id=series_id)
                )
        except (BookingDenied, SlotTaken) as exc:
            failures.append(exc)
            skipped.append(
                {
                    "start": start.isoformat(),
                    "end": end.isoformat(),
                    "code": exc.code,
                    "reasons": exc.extra.get("reasons", _SKIPPED_SLOT),
                }
            )
    if not created:
        raise failures[0]
    return SeriesResult(series_id=series_id, created=created, skipped=skipped)


@dataclass(frozen=True, slots=True)
class SeriesCancelResult:
    series_id: UUID
    cancelled: list[Booking]
    skipped: list[dict[str, str]]


_CANCELLABLE = (S.AWAITING_PAYMENT, S.PENDING_APPROVAL, S.CONFIRMED)


@transaction.atomic
def cancel_series(*, access: Access, series_id: UUID) -> SeriesCancelResult:
    """Cancel the occurrences of a series that have not started. Each one follows the normal
    cancel rules (deadline, refund); one that cannot be cancelled is reported and the rest go
    ahead."""
    seen = visible_bookings(access).filter(series_id=series_id)
    if not seen.exists():
        raise NotFound("No booking series with this id.")
    upcoming = seen.filter(status__in=_CANCELLABLE, start_at__gt=timezone.now()).order_by(
        "start_at"
    )
    cancelled: list[Booking] = []
    skipped: list[dict[str, str]] = []
    for booking in upcoming:
        try:
            with transaction.atomic():
                cancelled.append(cancel(access=access, booking_id=booking.id))
        except (InvalidTransition, Forbidden) as exc:
            skipped.append({"bookingId": str(booking.id), "reason": exc.detail or exc.title})
    return SeriesCancelResult(series_id=series_id, cancelled=cancelled, skipped=skipped)


# ---------- check-in tokens (D-011) ----------


def _check_in_secret() -> str:
    return settings.JWT["SECRET"]


@transaction.atomic
def issue_check_in_token(*, access: Access, booking_id: UUID) -> dict[str, Any]:
    """A signed code for a confirmed booking, valid for a few minutes and never beyond the
    end of the check-in window. The member who owns the booking (or staff who can check
    anyone in) may ask for it."""
    booking = get_booking(access=access, booking_id=booking_id)
    _check_in_perm(access, booking)
    if booking.status != S.CONFIRMED:
        raise InvalidTransition(
            f"Only a confirmed booking can be checked in; this one is {booking.status}."
        )
    now = timezone.now()
    closes = lc.check_in_window(booking, _applied(booking).body)[1]
    if now >= closes:
        raise InvalidTransition("The check-in window has closed.")
    expires = min(now + timedelta(seconds=settings.CHECK_IN_TOKEN_TTL_SECONDS), closes)
    token = checkin_token.issue(
        secret=_check_in_secret(),
        tenant_id=booking.tenant_id,
        booking_id=booking.id,
        now=now,
        expires=expires,
    )
    return {"token": token, "expiresAt": expires, "bookingId": booking.id}


@transaction.atomic
def check_in_with_token(*, token: str) -> Booking:
    """A device presents a token: the tenant comes from the token (no JWT, no header), the
    move is the same `check_in` a member or admin makes, with the token as the actor. The
    check-in window still applies, and a booking that is no longer confirmed refuses."""
    tenant_id, booking_id = checkin_token.verify(secret=_check_in_secret(), token=token)
    activate_tenant(tenant_id)
    booking = Booking.objects.select_for_update().filter(id=booking_id).first()
    if booking is None:
        raise NotFound("No booking with this id.")
    return transition(
        booking,
        "check_in",
        actor=Actor(kind=ActorKind.CHECK_IN_TOKEN),
        applied=_applied(booking),
    )


# ---------- the console's "what is coming up" ----------


def upcoming_summary(*, access: Access) -> list[dict[str, Any]]:
    """Per resource, how many open bookings the caller can see start from now on, and the
    soonest start in the site's own timezone. Soonest first."""
    rows = list(
        visible_bookings(access)
        .filter(status__in=OPEN_STATUSES, start_at__gt=timezone.now())
        .values("resource_id", "location_id")
        .annotate(count=Count("id"), next_start=Min("start_at"))
        .order_by("next_start")
    )
    zones = {
        location_id: ZoneInfo(resources.get_location(location_id).timezone)
        for location_id in {r["location_id"] for r in rows}
    }
    return [
        {
            "resourceId": r["resource_id"],
            "upcomingBookingCount": r["count"],
            "nextBookingStart": r["next_start"].astimezone(zones[r["location_id"]]),
        }
        for r in rows
    ]


# ---------- what notifications need ----------


def notification_context(*, booking_id: UUID) -> dict[str, Any] | None:
    """The facts of a booking for a message (notifications module), in the site's own time."""
    b = Booking.objects.filter(id=booking_id).select_related("resource", "location").first()
    if b is None:
        return None
    tz = ZoneInfo(b.location.timezone)
    return {
        "memberId": b.booker_membership_id,
        "bookingId": str(b.id),
        "bookingCode": b.public_code,
        "resourceName": b.resource.name,
        "siteName": b.location.name,
        "start": b.start_at.astimezone(tz).strftime("%Y-%m-%d %H:%M"),
        "end": b.end_at.astimezone(tz).strftime("%Y-%m-%d %H:%M"),
    }


def has_unsettled_bookings(resource_id: UUID) -> bool:
    return (
        Booking.objects.filter(
            allocations__resource_id=resource_id,
            allocations__closed_at__isnull=True,
            status__in=OPEN_STATUSES,
        )
        .filter(Q(end_at__gt=timezone.now()) | Q(status=S.CHECKED_IN))
        .exists()
    )


def check_resource_relocation(resource_id: UUID) -> None:
    if has_unsettled_bookings(resource_id):
        raise ValidationFailed.one(
            "siteId",
            "This resource has upcoming or running bookings. Settle them before moving it.",
        )

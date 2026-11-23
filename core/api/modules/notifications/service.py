"""Public interface of the notifications module (D-012): templates per event per channel.

A tenant turns a channel on for an event by saving a template for it; the worker then sends it
when the event arrives (consumers.py subscribes to the events in catalogue.EVENTS). Delivery
reads the booker's contact details from the users module and the booking's facts from the
booking module's public service; it never changes a booking. Every attempt is one row in
notification_deliveries, unique per event and channel, so a replayed event sends nothing twice.
"""

from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import QuerySet

from kernel.errors import NotFound, ValidationFailed
from modules.booking import service as booking
from modules.events import service as events
from modules.notifications import catalogue, channels
from modules.notifications.models import DeliveryStatus, NotificationDelivery, NotificationTemplate
from modules.users import service as users

# ---------- templates ----------


def _check(
    *,
    event_name: str,
    channel: str,
    subject: str | None,
    body: str,
    provider_template_id: str | None,
) -> None:
    errors: list[dict[str, str]] = []
    if event_name not in catalogue.EVENTS:
        errors.append(
            {"field": "eventName", "message": f"Use one of: {', '.join(catalogue.EVENTS)}."}
        )
    if channel not in catalogue.CHANNELS:
        errors.append(
            {"field": "channel", "message": f"Use one of: {', '.join(catalogue.CHANNELS)}."}
        )
    if errors:
        raise ValidationFailed(errors)
    if channel == catalogue.EMAIL and not (subject or "").strip():
        errors.append({"field": "subject", "message": "An e-mail needs a subject."})
    if channel != catalogue.EMAIL and subject:
        errors.append({"field": "subject", "message": "Only e-mail has a subject."})
    if channel == catalogue.ZALO_ZNS and not provider_template_id:
        errors.append(
            {"field": "providerTemplateId", "message": "Zalo ZNS needs the approved template id."}
        )
    if channel != catalogue.ZALO_ZNS and provider_template_id:
        errors.append(
            {"field": "providerTemplateId", "message": "Only Zalo ZNS has a template id."}
        )
    if len(body) > catalogue.MAX_BODY[channel]:
        errors.append(
            {"field": "body", "message": f"At most {catalogue.MAX_BODY[channel]} characters."}
        )
    unknown = catalogue.placeholders_in(f"{subject or ''} {body}") - set(catalogue.PLACEHOLDERS)
    if unknown:
        errors.append(
            {
                "field": "body",
                "message": f"Unknown placeholder {sorted(unknown)[0]}. "
                f"Use: {', '.join(catalogue.PLACEHOLDERS)}.",
            }
        )
    if errors:
        raise ValidationFailed(errors)


@transaction.atomic
def upsert_template(
    *,
    tenant_id: UUID,
    membership_id: UUID,
    event_name: str,
    channel: str,
    enabled: bool,
    subject: str | None,
    body: str,
    provider_template_id: str | None,
) -> NotificationTemplate:
    """Create or replace the template of one event on one channel."""
    _check(
        event_name=event_name,
        channel=channel,
        subject=subject,
        body=body,
        provider_template_id=provider_template_id,
    )
    row, created = NotificationTemplate.objects.select_for_update().update_or_create(
        tenant_id=tenant_id,
        event_name=event_name,
        channel=channel,
        defaults={
            "enabled": enabled,
            "subject": subject,
            "body": body,
            "provider_template_id": provider_template_id,
        },
    )
    _emit(row, "created" if created else "updated", membership_id)
    return row


@transaction.atomic
def delete_template(*, tenant_id: UUID, membership_id: UUID, event_name: str, channel: str) -> None:
    row = (
        NotificationTemplate.objects.select_for_update()
        .filter(event_name=event_name, channel=channel)
        .first()
    )
    if row is None:
        raise NotFound("No template for this event and channel.")
    _emit(row, "deleted", membership_id)
    row.delete()


def _emit(row: NotificationTemplate, what: str, membership_id: UUID) -> None:
    events.emit_event(
        tenant_id=row.tenant_id,
        name=f"notification_template.{what}",
        subject_type="notification_template",
        subject_id=row.id,
        actor=events.user_actor(membership_id),
        data={"eventName": row.event_name, "channel": row.channel, "enabled": row.enabled},
    )


def list_templates() -> QuerySet[NotificationTemplate]:
    return NotificationTemplate.objects.all()


def list_deliveries(
    *,
    event_name: str | None,
    channel: str | None,
    status: str | None,
    booking_id: UUID | None,
) -> QuerySet[NotificationDelivery]:
    qs = NotificationDelivery.objects.all()
    for column, value in (
        ("event_name", event_name),
        ("channel", channel),
        ("status", status.upper() if status else None),
        ("booking_id", booking_id),
    ):
        if value:
            qs = qs.filter(**{column: value})
    return qs


# ---------- delivery (the worker, from consumers.py) ----------


def _facts(event: dict[str, Any]) -> tuple[UUID, UUID | None, dict[str, str]] | None:
    """(who is told, which booking, placeholder values) for an event; None if there is nobody."""
    data = event.get("data") or {}
    if event["name"].startswith("credits."):
        member = data.get("membershipId")
        if not member:
            return None
        values = {"credits": str(data.get("credits", "")), "balance": str(data.get("balance", ""))}
        booking_id = UUID(data["bookingId"]) if data.get("bookingId") else None
        return UUID(member), booking_id, values
    facts = booking.notification_context(booking_id=UUID(event["subject"]["id"]))
    if facts is None:
        return None
    member_id = facts.pop("memberId")
    return member_id, UUID(facts["bookingId"]), {k: v for k, v in facts.items() if k != "bookingId"}


def deliver_event(event: dict[str, Any]) -> None:
    """Send every enabled template of this event. A channel that already went out for this
    event is not sent again. If every send fails the event is retried later; if only some do,
    the failures stay visible in notification_deliveries and nothing is sent twice."""
    templates = list(NotificationTemplate.objects.filter(event_name=event["name"], enabled=True))
    if not templates:
        return
    facts = _facts(event)
    if facts is None:
        return
    member_id, booking_id, values = facts
    contact = users.contact_of(membership_id=member_id)
    values = {"memberName": contact.name, **values}
    event_id = UUID(event["id"])
    attempted, failed = 0, 0
    for template in templates:
        row = NotificationDelivery.objects.filter(
            event_id=event_id, channel=template.channel
        ).first()
        if row is not None and row.status != DeliveryStatus.FAILED:
            continue
        subject = catalogue.render(template.subject or "", values) or None
        body = catalogue.render(template.body, values)
        recipient = contact.email if template.channel == catalogue.EMAIL else contact.phone
        status, detail = DeliveryStatus.SENT, None
        if not recipient:
            status = DeliveryStatus.SKIPPED
            detail = (
                "No e-mail address." if template.channel == catalogue.EMAIL else "No phone number."
            )
        else:
            attempted += 1
            try:
                channels.send(
                    channel=template.channel,
                    recipient=recipient,
                    subject=subject,
                    body=body,
                    template_id=template.provider_template_id,
                )
            except channels.DeliveryError as exc:
                status, detail = DeliveryStatus.FAILED, str(exc)[:500]
                failed += 1
        NotificationDelivery.objects.update_or_create(
            tenant_id=template.tenant_id,
            event_id=event_id,
            channel=template.channel,
            defaults={
                "event_name": event["name"],
                "membership_id": member_id,
                "booking_id": booking_id,
                "recipient": recipient,
                "status": status,
                "detail": detail,
                "subject": subject,
                "body": body,
            },
        )
    if attempted and failed == attempted:
        raise channels.DeliveryError("Every channel failed; the event will be retried.")

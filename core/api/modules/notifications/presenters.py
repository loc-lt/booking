"""Response shapes of the notifications module, named exactly like contracts/openapi.yaml."""

from typing import Any

from modules.notifications.models import NotificationDelivery, NotificationTemplate


def template_json(t: NotificationTemplate) -> dict[str, Any]:
    return {
        "id": str(t.id),
        "eventName": t.event_name,
        "channel": t.channel,
        "enabled": t.enabled,
        "subject": t.subject,
        "body": t.body,
        "providerTemplateId": t.provider_template_id,
        "updatedAt": t.updated_at.isoformat(),
    }


def present_templates(rows: list[NotificationTemplate]) -> list[dict[str, Any]]:
    return [template_json(t) for t in rows]


def delivery_json(d: NotificationDelivery) -> dict[str, Any]:
    return {
        "id": str(d.id),
        "eventId": str(d.event_id),
        "eventName": d.event_name,
        "channel": d.channel,
        "memberId": str(d.membership_id) if d.membership_id else None,
        "bookingId": str(d.booking_id) if d.booking_id else None,
        "recipient": d.recipient,
        "status": d.status.lower(),
        "detail": d.detail,
        "subject": d.subject,
        "body": d.body,
        "createdAt": d.created_at.isoformat(),
    }


def present_deliveries(rows: list[NotificationDelivery]) -> list[dict[str, Any]]:
    return [delivery_json(d) for d in rows]

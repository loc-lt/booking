"""Response shapes of the booking module, named exactly like contracts/openapi.yaml.

Plain functions, not ModelSerializers: a booking is assembled from several tables, the
contract's names differ from the columns, and nested JSON (customFieldValues) must keep its keys.
"""

from typing import Any
from zoneinfo import ZoneInfo

from modules.booking import service
from modules.booking.service import BookingView
from modules.config import service as config
from modules.config.service import flow_config_from_body


def payment_summary_json(payment: Any) -> dict[str, Any] | None:
    if payment is None:
        return None
    return {
        "id": str(payment.id),
        "status": payment.status.lower(),
        "amountMinor": payment.amount_minor,
        "refundedAmountMinor": payment.refunded_minor,
        "currency": payment.currency,
        "expiresAt": payment.expires_at.isoformat() if payment.expires_at else None,
    }


def history_entry_json(log: Any) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "toStatus": log.to_status,
        "occurredAt": log.at.isoformat(),
        "actor": (
            {"type": "user", "id": str(log.actor_membership_id)}
            if log.actor_membership_id
            else {"type": "system"}
        ),
    }
    if log.from_status:
        entry["fromStatus"] = log.from_status
    if log.note:
        entry["reason"] = log.note
    return entry


def booking_json(view: BookingView) -> dict[str, Any]:
    b = view.row
    tz = ZoneInfo(view.timezone)
    return {
        "id": str(b.id),
        "resourceId": str(b.resource_id),
        "resourceTypeId": str(b.resource_type_id),
        "siteId": str(b.location_id),
        "memberId": str(b.booker_membership_id),
        # Start and end in the site's own offset, as in the contract's examples.
        "start": b.start_at.astimezone(tz).isoformat(),
        "end": b.end_at.astimezone(tz).isoformat(),
        "status": b.status,
        "customFieldValues": b.attributes,
        "formSnapshot": config.booking_form_snapshot(b.form_version_id, b.schema_id),
        "extras": b.extras,
        "totalAmountMinor": b.amount_minor,
        "currency": b.currency,
        "appliedConfig": {
            "flowConfigVersion": view.applied.version,
            "ruleSetVersion": view.applied.rule_set_version,
            **flow_config_from_body(view.applied.body),
        },
        "history": [history_entry_json(log) for log in view.history],
        "publicCode": b.public_code,
        "seriesId": str(b.series_id) if b.series_id else None,
        "channel": b.channel,
        "payment": payment_summary_json(view.payment),
        "createdAt": b.created_at.isoformat(),
        "updatedAt": b.updated_at.isoformat(),
    }


def present_booking(booking: Any) -> dict[str, Any]:
    return present_bookings([booking])[0]


def present_bookings(rows: list[Any]) -> list[dict[str, Any]]:
    return [booking_json(view) for view in service.describe(rows)]


def series_json(result: service.SeriesResult) -> dict[str, Any]:
    """POST /bookings/series: the occurrences that were booked and the ones that were refused."""
    return {
        "seriesId": str(result.series_id),
        "createdCount": len(result.created),
        "skippedCount": len(result.skipped),
        "bookings": present_bookings(result.created),
        "skipped": result.skipped,
    }


def series_cancel_json(result: service.SeriesCancelResult) -> dict[str, Any]:
    return {
        "seriesId": str(result.series_id),
        "cancelled": present_bookings(result.cancelled),
        "skipped": result.skipped,
    }


def check_in_token_json(issued: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": issued["token"],
        "expiresAt": issued["expiresAt"].isoformat(),
        "bookingId": str(issued["bookingId"]),
    }


def upcoming_summary_json(rows: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "resources": [
            {
                "resourceId": str(r["resourceId"]),
                "upcomingBookingCount": r["upcomingBookingCount"],
                "nextBookingStart": r["nextBookingStart"].isoformat(),
            }
            for r in rows
        ]
    }

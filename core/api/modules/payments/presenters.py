"""Response shapes of the payments module, named exactly like contracts/openapi.yaml."""

from typing import Any

from kernel.history import history_of
from modules.payments import service
from modules.payments.models import Payment, PaymentEvent, Refund


def refund_json(r: Refund) -> dict[str, Any]:
    return {
        "id": str(r.id),
        "paymentId": str(r.payment_id),
        "amountMinor": r.amount_minor,
        "status": r.status.lower(),
        "reasonCode": r.reason_code,
        "appliedRule": r.applied_rule,
        "createdAt": r.requested_at.isoformat(),
        "completedAt": r.completed_at.isoformat() if r.completed_at else None,
    }


def event_json(e: PaymentEvent) -> dict[str, Any]:
    return {
        "id": str(e.id),
        "paymentId": str(e.payment_id) if e.payment_id else None,
        "gateway": e.gateway,
        "gatewayEventId": e.gateway_event_id,
        "type": e.type,
        "signatureVerified": e.signature_verified,
        "outcome": e.outcome.lower(),
        "receivedAt": e.received_at.isoformat(),
    }


def history_entry_json(h: Any) -> dict[str, Any]:
    return {
        "fromStatus": h.from_status.lower() if h.from_status else None,
        "toStatus": h.to_status.lower(),
        "action": h.action.lower(),
        "actorKind": h.actor_kind.lower(),
        "occurredAt": h.at.isoformat(),
    }


def payment_json(p: Payment) -> dict[str, Any]:
    return {
        "id": str(p.id),
        "bookingId": str(p.booking_id),
        "status": p.status.lower(),
        "amountMinor": p.amount_minor,
        "refundedAmountMinor": p.refunded_minor,
        "currency": p.currency,
        "gateway": p.gateway,
        "gatewayRef": p.gateway_payment_ref,
        "method": p.method,
        "sessionId": p.gateway_session_id,
        "expiresAt": p.expires_at.isoformat() if p.expires_at else None,
        "paidAt": p.paid_at.isoformat() if p.paid_at else None,
        "createdAt": p.created_at.isoformat(),
        "updatedAt": p.updated_at.isoformat(),
        "refunds": [refund_json(r) for r in service.refunds_of(p.id)],
        "events": [event_json(e) for e in service.events_of(p.id)],
        "history": [history_entry_json(h) for h in history_of("payment", p.id)],
    }


def present_payment(payment_id: Any) -> dict[str, Any]:
    return payment_json(service.get_payment(payment_id))

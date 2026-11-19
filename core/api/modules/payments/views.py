from uuid import UUID

from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import PublicAPIView, TenantAPIView, require_perm
from kernel.serializers import parse_input
from modules.booking import service as booking
from modules.payments import service
from modules.payments.presenters import event_json, payment_json, present_payment
from modules.payments.serializers import MarkPaymentPaidRequest


class PaymentDetailView(TenantAPIView):
    def get(self, request: Request, payment_id: UUID) -> Response:
        payment = booking.get_payment_for(access=request.access, payment_id=payment_id)
        return Response(payment_json(payment))


class MarkPaidView(TenantAPIView):
    def post(self, request: Request, payment_id: UUID) -> Response:
        data = parse_input(MarkPaymentPaidRequest, request.data)
        booking.mark_paid(
            access=request.access,
            payment_id=payment_id,
            method=data["method"],
            note=data.get("note") or None,
        )
        return Response(present_payment(payment_id))


class RefundSucceededView(TenantAPIView):
    def post(self, request: Request, refund_id: UUID) -> Response:
        refund = booking.mark_refunded(access=request.access, refund_id=refund_id)
        return Response(present_payment(refund.payment_id))


class ReconciliationView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.PAYMENT_READ)
        return Response({"data": [event_json(e) for e in service.reconciliation_queue()]})


class PaymentWebhookView(PublicAPIView):
    """POST /webhooks/payments/{gateway}/tenants/{tenantId}. No JWT, no X-Tenant-Id: the gateway
    signs the raw body (X-Signature: HMAC-SHA256 hex). The tenant comes from the callback URL
    registered with the gateway, because payments sit behind RLS (API_KICH_BAN.md 7.1).
    Every stored message gets 200, duplicates and bad signatures included, so the gateway
    stops resending; the outcome is in the body and in payment_events."""

    def post(self, request: Request, gateway: str, tenant_id: UUID) -> Response:
        result = booking.receive_payment_webhook(
            gateway=gateway,
            raw_body=request.body,
            signature=request.headers.get("X-Signature", ""),
            tenant_id=tenant_id,
        )
        return Response({"received": True, "outcome": result.outcome.lower()})

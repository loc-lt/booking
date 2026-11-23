from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel.access import TenantAPIView
from kernel.idempotency import HEADER, run_idempotent
from kernel.pagination import paginate
from kernel.serializers import build_input, parse_input
from modules.credits import service
from modules.credits.presenters import balance_json, grant_json, present_entries
from modules.credits.serializers import AddCreditsRequest, CreditMemberQuery


class CreditBalanceView(TenantAPIView):
    def get(self, request: Request) -> Response:
        member_id, balance = service.get_balance(
            access=request.access, **build_input(CreditMemberQuery, request.query_params)
        )
        return Response(balance_json(member_id, balance))


class CreditEntryListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        entries = service.list_entries(
            access=request.access, **build_input(CreditMemberQuery, request.query_params)
        )
        return Response(paginate(entries, request.query_params, present_entries))


class CreditGrantView(TenantAPIView):
    """POST /credits/grants: a purchase, a free grant or a correction. Idempotent, because a
    retried purchase must not credit the member twice."""

    def post(self, request: Request) -> Response:
        data = parse_input(AddCreditsRequest, request.data)

        def handle() -> Response:
            entry, balance = service.add_credits(
                access=request.access,
                member_id=data["memberId"],
                credits=data["credits"],
                kind=data["kind"],
                note=data.get("note") or None,
            )
            return Response(grant_json(entry, balance), status=status.HTTP_201_CREATED)

        return run_idempotent(
            tenant_id=request.access.tenant_id,
            membership_id=request.access.membership_id,
            key=request.headers.get(HEADER),
            endpoint="POST /credits/grants",
            body=request.data,
            handler=handle,
        )

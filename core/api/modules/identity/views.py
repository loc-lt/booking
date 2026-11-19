from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from kernel.access import ThrottledPublicAPIView
from kernel.params import user_agent
from kernel.serializers import parse_input
from modules.identity import service
from modules.identity.serializers import (
    AcceptRequest,
    ChangeRequest,
    ForgotRequest,
    GuestRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetRequest,
)


class RegisterView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        d = parse_input(RegisterRequest, request.data)
        tokens = service.register(
            email=d["email"],
            password=d["password"],
            full_name=d["fullName"],
            user_agent=user_agent(request),
        )
        return Response(tokens.json(), status=status.HTTP_201_CREATED)


class LoginView(ThrottledPublicAPIView):
    """Runs outside the request transaction (urls.py): a failed attempt must stay counted."""

    def post(self, request: Request) -> Response:
        d = parse_input(LoginRequest, request.data)
        tokens = service.login(
            email=d["email"], password=d["password"], user_agent=user_agent(request)
        )
        return Response(tokens.json())


class RefreshView(ThrottledPublicAPIView):
    """Outside the request transaction too: revoking a leaked family must stick."""

    def post(self, request: Request) -> Response:
        d = parse_input(RefreshRequest, request.data)
        tokens = service.refresh(refresh_token=d["refreshToken"], user_agent=user_agent(request))
        return Response(tokens.json())


class LogoutView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        service.logout(refresh_token=parse_input(RefreshRequest, request.data)["refreshToken"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ForgotView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        service.forgot_password(email=parse_input(ForgotRequest, request.data)["email"])
        return Response({"sent": True}, status=status.HTTP_202_ACCEPTED)


class ResetView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        d = parse_input(ResetRequest, request.data)
        tokens = service.reset_password(
            token=d["token"], password=d["password"], user_agent=user_agent(request)
        )
        return Response(tokens.json())


class AcceptInvitationLinkView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        d = parse_input(AcceptRequest, request.data)
        tokens, tenant_id = service.accept_invitation(
            token=d["token"],
            password=d.get("password"),
            full_name=d.get("fullName"),
            user_agent=user_agent(request),
        )
        return Response({**tokens.json(), "tenantId": str(tenant_id)})


class GuestView(ThrottledPublicAPIView):
    def post(self, request: Request) -> Response:
        d = parse_input(GuestRequest, request.data)
        tokens, member_id = service.guest(
            tenant_id=d["tenantId"], name=d["name"], email=d.get("email"), phone=d.get("phone")
        )
        return Response(
            {**tokens.json(), "tenantId": str(d["tenantId"]), "memberId": str(member_id)},
            status=status.HTTP_201_CREATED,
        )


class ChangePasswordView(APIView):
    """Needs a token (any tenant or none)."""

    def post(self, request: Request) -> Response:
        d = parse_input(ChangeRequest, request.data)
        tokens = service.change_password(
            user_id=request.user.user_id,
            current=d["currentPassword"],
            new=d["newPassword"],
            user_agent=user_agent(request),
        )
        return Response(tokens.json())


class MyTenantsView(APIView):
    """GET /me/tenants: which tenants can I work in? No X-Tenant-Id."""

    def get(self, request: Request) -> Response:
        return Response({"data": service.tenants_of(request.user.user_id)})

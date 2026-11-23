from uuid import UUID

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, TenantScopedAPIView, require_perm, require_somewhere
from kernel.pagination import paginate
from kernel.serializers import parse_input
from modules.users import service
from modules.users.presenters import (
    me_json,
    members_json,
    permissions_json,
    present_member,
    role_json,
)
from modules.users.serializers import (
    CreateRoleRequest,
    InviteRequest,
    MemberListQuery,
    SetPermissionsRequest,
    SetRolesRequest,
    UpdateMeRequest,
)


class MeView(TenantAPIView):
    def get(self, request: Request) -> Response:
        return Response(me_json(request.access))

    def patch(self, request: Request) -> Response:
        data = parse_input(UpdateMeRequest, request.data)
        service.set_own_phone(access=request.access, phone=data["phone"])
        return Response(me_json(request.access))


class AcceptInvitationView(TenantScopedAPIView):
    """The only call a not-yet-active member may make: no Access is resolved."""

    def post(self, request: Request) -> Response:
        membership = service.accept_invitation(
            user_id=request.user.user_id, tenant_id=request.tenant_id
        )
        return Response(present_member(membership.id))


class PermissionListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        return Response({"data": permissions_json()})


class RoleListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_somewhere(request.access, perms.MEMBER_READ)
        return Response({"data": [role_json(r) for r in service.list_roles()]})

    def post(self, request: Request) -> Response:
        require_perm(request.access, perms.ROLE_MANAGE)
        data = parse_input(CreateRoleRequest, request.data)
        role = service.create_role(
            tenant_id=request.access.tenant_id,
            code=data["code"],
            name=data["name"],
            permissions=data["permissions"],
        )
        return Response(role_json(role), status=status.HTTP_201_CREATED)


class RolePermissionsView(TenantAPIView):
    def put(self, request: Request, role_id: UUID) -> Response:
        require_perm(request.access, perms.ROLE_MANAGE)
        data = parse_input(SetPermissionsRequest, request.data)
        role = service.set_role_permissions(
            role_id=role_id, permissions=data["permissions"], name=data.get("name")
        )
        return Response(role_json(role))


class MemberListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_somewhere(request.access, perms.MEMBER_READ)
        query = parse_input(MemberListQuery, request.query_params)
        members = service.list_members_qs(status=query.get("status"), search=query.get("q"))
        return Response(paginate(members, request.query_params, members_json))


class MemberInviteView(TenantAPIView):
    def post(self, request: Request) -> Response:
        require_perm(request.access, perms.MEMBER_MANAGE)
        data = parse_input(InviteRequest, request.data)
        membership = service.invite_member(
            access=request.access,
            email=data["email"],
            display_name=data.get("displayName") or None,
            grants=service.resolve_grants(data["roles"]),
        )
        return Response(present_member(membership.id), status=status.HTTP_201_CREATED)


class MemberDetailView(TenantAPIView):
    def get(self, request: Request, membership_id: UUID) -> Response:
        if membership_id != request.access.membership_id:
            require_somewhere(request.access, perms.MEMBER_READ)
        return Response(present_member(membership_id))


class MemberRolesView(TenantAPIView):
    def put(self, request: Request, membership_id: UUID) -> Response:
        require_perm(request.access, perms.MEMBER_MANAGE)
        data = parse_input(SetRolesRequest, request.data)
        service.set_member_roles(
            access=request.access,
            membership_id=membership_id,
            grants=service.resolve_grants(data["roles"]),
        )
        return Response(present_member(membership_id))


class MemberDisableView(TenantAPIView):
    disable = True

    def post(self, request: Request, membership_id: UUID) -> Response:
        require_perm(request.access, perms.MEMBER_MANAGE)
        service.set_member_status(
            access=request.access, membership_id=membership_id, disable=self.disable
        )
        return Response(present_member(membership_id))


class MemberEnableView(MemberDisableView):
    disable = False

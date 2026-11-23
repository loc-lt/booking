"""Response shapes of the users module, named exactly like contracts/openapi.yaml."""

from typing import Any
from uuid import UUID

from kernel import permissions as perms
from kernel.access import Access
from modules.users import service
from modules.users.models import Membership, Role


def role_json(role: Role) -> dict[str, Any]:
    return {
        "id": str(role.id),
        "code": role.code,
        "name": role.name,
        "isSystem": role.is_system,
        "permissions": service.role_permissions(role),
        "createdAt": role.created_at.isoformat(),
    }


def members_json(rows: list[Membership]) -> list[dict[str, Any]]:
    grants = service.grants_of([m.id for m in rows])
    return [
        {
            "id": str(m.id),
            "userId": str(m.user_id),
            "email": m.user.email,
            "phone": m.user.phone,
            "displayName": m.display_name or m.user.full_name or None,
            "status": m.status.lower(),
            "roles": grants[m.id],
            "invitedBy": str(m.invited_by_id) if m.invited_by_id else None,
            "joinedAt": m.joined_at.isoformat() if m.joined_at else None,
            "createdAt": m.created_at.isoformat(),
        }
        for m in rows
    ]


def present_member(membership_id: UUID) -> dict[str, Any]:
    return members_json([service.get_member(membership_id)])[0]


def me_json(access: Access) -> dict[str, Any]:
    return {
        "userId": str(access.user_id),
        "tenantId": str(access.tenant_id),
        "member": present_member(access.membership_id),
        "permissions": {
            code: sorted("*" if s is None else str(s) for s in scopes)
            for code, scopes in sorted(access.permissions.items())
        },
    }


def permissions_json() -> list[dict[str, str]]:
    return [
        {"code": code, "description": text} for code, text in sorted(perms.DESCRIPTIONS.items())
    ]

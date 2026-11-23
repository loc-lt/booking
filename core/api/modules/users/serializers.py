"""Request shapes of the users module: types, required fields, patterns."""

from rest_framework import serializers

from modules.users.models import MembershipStatus


class UpdateMeRequest(serializers.Serializer):
    phone = serializers.CharField(allow_null=True, max_length=20)


class GrantSerializer(serializers.Serializer):
    role = serializers.CharField(max_length=64, help_text="Role code (e.g. staff) or role id")
    siteId = serializers.UUIDField(required=False, allow_null=True, default=None)


class InviteRequest(serializers.Serializer):
    email = serializers.EmailField()
    displayName = serializers.CharField(max_length=200, required=False, allow_blank=True)
    roles = GrantSerializer(many=True)


class SetRolesRequest(serializers.Serializer):
    roles = GrantSerializer(many=True)


class CreateRoleRequest(serializers.Serializer):
    code = serializers.CharField(max_length=41)
    name = serializers.CharField(max_length=200)
    permissions = serializers.ListField(child=serializers.CharField(), allow_empty=True)


class SetPermissionsRequest(serializers.Serializer):
    name = serializers.CharField(max_length=200, required=False)
    permissions = serializers.ListField(child=serializers.CharField(), allow_empty=True)


class MemberListQuery(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[value.lower() for value in MembershipStatus.values], required=False
    )
    q = serializers.CharField(required=False)

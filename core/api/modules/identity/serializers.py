"""Request shapes of the identity module: types, required fields, patterns."""

from rest_framework import serializers


class RegisterRequest(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(max_length=200, trim_whitespace=False)
    fullName = serializers.CharField(max_length=200)


class LoginRequest(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(max_length=200, trim_whitespace=False)


class RefreshRequest(serializers.Serializer):
    refreshToken = serializers.CharField(max_length=200)


class ForgotRequest(serializers.Serializer):
    email = serializers.EmailField()


class ResetRequest(serializers.Serializer):
    token = serializers.CharField(max_length=200)
    password = serializers.CharField(max_length=200, trim_whitespace=False)


class ChangeRequest(serializers.Serializer):
    currentPassword = serializers.CharField(max_length=200, trim_whitespace=False)
    newPassword = serializers.CharField(max_length=200, trim_whitespace=False)


class AcceptRequest(serializers.Serializer):
    token = serializers.CharField(max_length=200)
    password = serializers.CharField(max_length=200, trim_whitespace=False, required=False)
    fullName = serializers.CharField(max_length=200, required=False)


class GuestRequest(serializers.Serializer):
    tenantId = serializers.UUIDField()
    name = serializers.CharField(max_length=200)
    email = serializers.EmailField(required=False)
    phone = serializers.RegexField(r"^\+?[0-9 ()\-.]{6,20}$", required=False)

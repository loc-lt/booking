"""Request shapes of the notifications module: types, required fields, patterns."""

from typing import Any

from rest_framework import serializers

from modules.notifications.catalogue import CHANNELS


class UpsertTemplateRequest(serializers.Serializer):
    enabled = serializers.BooleanField(default=True)
    subject = serializers.CharField(max_length=200, required=False, allow_null=True)
    body = serializers.CharField(min_length=1, max_length=5000, trim_whitespace=False)
    providerTemplateId = serializers.CharField(max_length=100, required=False, allow_null=True)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "enabled": validated_data["enabled"],
            "subject": validated_data.get("subject"),
            "body": validated_data["body"],
            "provider_template_id": validated_data.get("providerTemplateId"),
        }


class DeliveryListQuery(serializers.Serializer):
    eventName = serializers.CharField(required=False)
    channel = serializers.ChoiceField(choices=CHANNELS, required=False)
    status = serializers.ChoiceField(choices=["sent", "failed", "skipped"], required=False)
    bookingId = serializers.UUIDField(required=False)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        return {
            "event_name": validated_data.get("eventName"),
            "channel": validated_data.get("channel"),
            "status": validated_data.get("status"),
            "booking_id": validated_data.get("bookingId"),
        }

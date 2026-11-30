"""Request shapes of the booking module: types, required fields, patterns. No business rules."""

from typing import Any

from rest_framework import serializers

from kernel.serializers import AwareDateTimeField
from modules.booking.models import BookingStatus
from modules.booking.service import BookingRequest


class ExtraSelection(serializers.Serializer):
    extraId = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, max_value=1000)


class CreateBookingRequest(serializers.Serializer):
    expectedFormVersionId = serializers.UUIDField(required=False, allow_null=True)
    expectedTotalMinor = serializers.IntegerField(min_value=0, required=False)
    extras = ExtraSelection(many=True, default=list, max_length=100)
    resourceId = serializers.UUIDField()
    memberId = serializers.UUIDField(required=False)
    start = AwareDateTimeField()
    end = AwareDateTimeField()
    customFieldValues = serializers.DictField(default=dict)

    def create(self, validated_data: dict[str, Any]) -> BookingRequest:
        return BookingRequest(
            resource_id=validated_data["resourceId"],
            expected_form_version_id=validated_data.get("expectedFormVersionId"),
            check_form_version="expectedFormVersionId" in validated_data,
            member_id=validated_data.get("memberId"),
            start=validated_data["start"],
            end=validated_data["end"],
            custom_field_values=validated_data["customFieldValues"],
            extras=validated_data["extras"],
            expected_total_minor=validated_data.get("expectedTotalMinor"),
        )


class PreviewBookingRequest(CreateBookingRequest):
    pass


class RejectBookingRequest(serializers.Serializer):
    reason = serializers.CharField(min_length=1, max_length=1000)


class BookingListQuery(serializers.Serializer):
    resourceId = serializers.UUIDField(required=False)
    resourceTypeId = serializers.UUIDField(required=False)
    siteId = serializers.UUIDField(required=False)
    memberId = serializers.UUIDField(required=False)
    status = serializers.ChoiceField(choices=BookingStatus.values, required=False)
    to = AwareDateTimeField(required=False)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        """The filters `service.list_bookings()` understands."""
        return {
            "resource_id": validated_data.get("resourceId"),
            "resource_type_id": validated_data.get("resourceTypeId"),
            "site_id": validated_data.get("siteId"),
            "member_id": validated_data.get("memberId"),
            "status": validated_data.get("status"),
            "from": validated_data.get("from"),
            "to": validated_data.get("to"),
        }


# "from" is a Python keyword, so the field cannot be declared in the class body.
BookingListQuery._declared_fields["from"] = AwareDateTimeField(required=False)

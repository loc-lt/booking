"""Request shapes of the availability module: types, required fields, patterns."""

from datetime import time
from typing import Any

from rest_framework import serializers

from kernel.serializers import AwareDateTimeField


class AvailabilityQuery(serializers.Serializer):
    siteId = serializers.UUIDField()
    resourceTypeId = serializers.UUIDField()
    date = serializers.DateField()
    resourceId = serializers.UUIDField(required=False)


class HoursRangeSerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6, help_text="0 = Monday")
    opens = serializers.TimeField(format="%H:%M")
    closes = serializers.TimeField(format="%H:%M")


class SetOpeningHoursRequest(serializers.Serializer):
    weekly = HoursRangeSerializer(many=True, allow_empty=True)

    def create(self, validated_data: dict[str, Any]) -> dict[int, list[tuple[time, time]]]:
        """The hours as `service.set_weekly_hours()` takes them: weekday -> [(opens, closes)]."""
        hours: dict[int, list[tuple[time, time]]] = {}
        for r in validated_data["weekly"]:
            hours.setdefault(r["weekday"], []).append((r["opens"], r["closes"]))
        return hours


class CreateExceptionRequest(serializers.Serializer):
    siteId = serializers.UUIDField(required=False)
    resourceTypeId = serializers.UUIDField(required=False)
    resourceId = serializers.UUIDField(required=False)
    kind = serializers.ChoiceField(choices=["block", "open"])
    start = AwareDateTimeField()
    end = AwareDateTimeField()
    reasonCode = serializers.CharField(max_length=64, required=False)
    note = serializers.CharField(max_length=1000, required=False, allow_blank=True)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """Valid scopes: siteId; siteId + resourceTypeId; resourceId alone (D-005)."""
        if ("siteId" in attrs) == ("resourceId" in attrs):
            raise serializers.ValidationError({"siteId": "Give siteId or resourceId, not both."})
        if "resourceTypeId" in attrs and "siteId" not in attrs:
            raise serializers.ValidationError(
                {"resourceTypeId": "A resource type is scoped within a site: add siteId."}
            )
        return attrs

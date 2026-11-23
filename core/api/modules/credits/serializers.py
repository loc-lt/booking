"""Request shapes of the credits module: types, required fields, patterns."""

from typing import Any

from rest_framework import serializers


class CreditMemberQuery(serializers.Serializer):
    memberId = serializers.UUIDField(required=False)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        return {"member_id": validated_data.get("memberId")}


class AddCreditsRequest(serializers.Serializer):
    memberId = serializers.UUIDField()
    credits = serializers.IntegerField(min_value=-1_000_000, max_value=1_000_000)
    kind = serializers.ChoiceField(choices=["purchase", "grant", "adjustment"])
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)

    def validate_credits(self, value: int) -> int:
        if value == 0:
            raise serializers.ValidationError("Use a whole number other than 0.")
        return value

"""DRF fields and the one way every view validates input."""

from typing import Any

from rest_framework import serializers


class AwareDateTimeField(serializers.DateTimeField):
    """The contract requires an offset: a time without one is ambiguous across sites."""

    def to_internal_value(self, value: Any) -> Any:
        parsed = super().to_internal_value(value)
        if isinstance(value, str) and not (
            value.endswith("Z") or "+" in value[10:] or "-" in value[10:]
        ):
            raise serializers.ValidationError("Include a UTC offset, e.g. +07:00 or Z.")
        return parsed


def parse_input(serializer_class: type[serializers.Serializer], data: Any) -> dict[str, Any]:
    """Validate a request body or query string; a bad one raises, the error handler answers."""
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def build_input(serializer_class: type[serializers.Serializer], data: Any) -> Any:
    """Validate, then let the serializer's own create() turn the input into a service command."""
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.save()

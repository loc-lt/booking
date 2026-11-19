"""Request shapes of the payments module: types, required fields, patterns."""

from rest_framework import serializers


class MarkPaymentPaidRequest(serializers.Serializer):
    method = serializers.ChoiceField(
        choices=["cash", "card", "bank_transfer", "other"], default="other"
    )
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)

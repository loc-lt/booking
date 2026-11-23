"""Request shapes of the rules module: types, required fields, patterns."""

from typing import Any

from rest_framework import serializers

from kernel.serializers import AwareDateTimeField
from modules.rules.engine import CONSEQUENCES, PRICE_PER


class RulePriceSerializer(serializers.Serializer):
    amountMinor = serializers.IntegerField(min_value=0)
    per = serializers.ChoiceField(choices=PRICE_PER)


class PublishRulesRequest(serializers.Serializer):
    baseVersion = serializers.IntegerField(min_value=0)
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)
    rules = serializers.ListField(child=serializers.DictField(), allow_empty=True, max_length=200)


class RuleListQuery(serializers.Serializer):
    siteId = serializers.UUIDField(required=False)
    resourceTypeId = serializers.UUIDField(required=False)
    resourceId = serializers.UUIDField(required=False)
    consequence = serializers.ChoiceField(choices=CONSEQUENCES, required=False)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        """The filters `service.list_rules()` takes: the exact scope asked for, a consequence."""
        scope = {k: str(v) for k, v in validated_data.items() if k.endswith("Id")}
        return {"scope": scope, "consequence": validated_data.get("consequence")}


class CreateRuleRequest(serializers.Serializer):
    label = serializers.CharField(max_length=200)
    scope = serializers.DictField(child=serializers.CharField())
    consequence = serializers.ChoiceField(choices=CONSEQUENCES)
    priority = serializers.IntegerField(default=0)
    when = serializers.DictField(allow_null=True, required=False)
    price = RulePriceSerializer(required=False)
    enabled = serializers.BooleanField(default=True)

    def create(self, validated_data: dict[str, Any]) -> dict[str, Any]:
        """The rule's fields as `service.create_rule()` takes them."""
        fields = dict(validated_data)
        if "price" in fields:
            fields["price"] = dict(fields["price"])
        return fields


class UpdateRuleRequest(serializers.Serializer):
    baseVersion = serializers.IntegerField(min_value=1)
    label = serializers.CharField(max_length=200)
    priority = serializers.IntegerField()
    when = serializers.DictField(allow_null=True, required=False)
    price = RulePriceSerializer(required=False)
    enabled = serializers.BooleanField()


class RuleImpactRequest(serializers.Serializer):
    scope = serializers.DictField(child=serializers.CharField())
    consequence = serializers.ChoiceField(choices=CONSEQUENCES)
    when = serializers.DictField(allow_null=True, required=False)
    to = AwareDateTimeField()


# "from" is a Python keyword, so the field cannot be declared in the class body.
RuleImpactRequest._declared_fields["from"] = AwareDateTimeField()

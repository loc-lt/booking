from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm
from kernel.serializers import build_input, parse_input
from modules.booking import service as booking
from modules.rules import references, service
from modules.rules.presenters import (
    rule_json,
    rule_list_json,
    rule_set_json,
    rule_set_summary_json,
)
from modules.rules.serializers import (
    CreateRuleRequest,
    PublishRulesRequest,
    RuleImpactRequest,
    RuleListQuery,
    UpdateRuleRequest,
)


class RuleSetView(TenantAPIView):
    """GET lists the current rules, PUT publishes a whole new rule set, POST adds one rule."""

    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.RULE_READ)
        filters = build_input(RuleListQuery, request.query_params)
        version, rules = service.list_rules(**filters)
        return Response(rule_list_json(version, rules))

    def put(self, request: Request) -> Response:
        require_perm(request.access, perms.RULE_PUBLISH)
        data = parse_input(PublishRulesRequest, request.data)
        row = service.publish(
            tenant_id=request.access.tenant_id,
            base_version=data["baseVersion"],
            rules=data["rules"],
            note=data.get("note") or None,
            membership_id=request.access.membership_id,
            **references.scope_checks(),
        )
        return Response(rule_set_json(row))

    def post(self, request: Request) -> Response:
        require_perm(request.access, perms.RULE_PUBLISH)
        rule = service.create_rule(
            tenant_id=request.access.tenant_id,
            fields=build_input(CreateRuleRequest, request.data),
            membership_id=request.access.membership_id,
            checks=references.scope_checks(),
        )
        return Response(rule_json(rule), status=status.HTTP_201_CREATED)


class RuleDetailView(TenantAPIView):
    """PATCH or DELETE one rule. Either one publishes the next rule set version."""

    def patch(self, request: Request, rule_id: str) -> Response:
        require_perm(request.access, perms.RULE_PUBLISH)
        data = parse_input(UpdateRuleRequest, request.data)
        rule = service.update_rule(
            tenant_id=request.access.tenant_id,
            rule_id=rule_id,
            base_version=data["baseVersion"],
            changes={k: v for k, v in data.items() if k != "baseVersion"},
            membership_id=request.access.membership_id,
            checks=references.scope_checks(),
        )
        return Response(rule_json(rule))

    def delete(self, request: Request, rule_id: str) -> Response:
        require_perm(request.access, perms.RULE_PUBLISH)
        service.delete_rule(
            tenant_id=request.access.tenant_id,
            rule_id=rule_id,
            membership_id=request.access.membership_id,
            checks=references.scope_checks(),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RuleImpactView(TenantAPIView):
    """POST /rules/impact: how many real bookings would a rule (usually a draft) hit?"""

    def post(self, request: Request) -> Response:
        data = parse_input(RuleImpactRequest, request.data)
        result = booking.rule_impact(
            access=request.access,
            scope=data["scope"],
            consequence=data["consequence"],
            when=data.get("when"),
            start=data["from"],
            end=data["to"],
        )
        return Response(result)


class RuleVersionListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.RULE_READ)
        return Response({"data": [rule_set_summary_json(r) for r in service.list_versions()]})


class RuleVersionDetailView(TenantAPIView):
    def get(self, request: Request, version: int) -> Response:
        require_perm(request.access, perms.RULE_READ)
        return Response(rule_set_json(service.get_version(version)))

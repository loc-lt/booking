from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm
from kernel.pagination import paginate
from kernel.serializers import build_input
from modules.notifications import service
from modules.notifications.presenters import (
    present_deliveries,
    present_templates,
    template_json,
)
from modules.notifications.serializers import DeliveryListQuery, UpsertTemplateRequest


class TemplateListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.NOTIFICATION_MANAGE)
        return Response(paginate(service.list_templates(), request.query_params, present_templates))


class TemplateDetailView(TenantAPIView):
    """PUT creates or replaces the template of one event on one channel; DELETE removes it
    (the channel is then off for that event)."""

    def put(self, request: Request, event_name: str, channel: str) -> Response:
        require_perm(request.access, perms.NOTIFICATION_MANAGE)
        template = service.upsert_template(
            tenant_id=request.access.tenant_id,
            membership_id=request.access.membership_id,
            event_name=event_name,
            channel=channel,
            **build_input(UpsertTemplateRequest, request.data),
        )
        return Response(template_json(template))

    def delete(self, request: Request, event_name: str, channel: str) -> Response:
        require_perm(request.access, perms.NOTIFICATION_MANAGE)
        service.delete_template(
            tenant_id=request.access.tenant_id,
            membership_id=request.access.membership_id,
            event_name=event_name,
            channel=channel,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeliveryListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.NOTIFICATION_MANAGE)
        deliveries = service.list_deliveries(**build_input(DeliveryListQuery, request.query_params))
        return Response(paginate(deliveries, request.query_params, present_deliveries))

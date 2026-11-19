from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm
from kernel.pagination import paginate
from kernel.params import uuid_param
from modules.events import service
from modules.events.presenters import events_json


class EventListView(TenantAPIView):
    """GET /events: the tenant's event log, newest first, with delivery state."""

    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.AUDIT_READ)
        events = service.list_events(
            tenant_id=request.access.tenant_id,
            subject_id=uuid_param(request.query_params, "subjectId"),
            name=request.query_params.get("name"),
        )
        return Response(paginate(events, request.query_params, events_json))

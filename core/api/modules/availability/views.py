from uuid import UUID

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm, require_somewhere
from kernel.pagination import paginate
from kernel.params import datetime_param, uuid_param
from kernel.serializers import build_input, parse_input
from modules.availability import service
from modules.availability.presenters import (
    exception_json,
    exceptions_json,
    present_resource_hours,
    present_site_hours,
)
from modules.availability.search import search
from modules.availability.serializers import (
    AvailabilityQuery,
    CreateExceptionRequest,
    SetOpeningHoursRequest,
)
from modules.booking import service as booking
from modules.resources import service as resources


class AvailabilityView(TenantAPIView):
    def get(self, request: Request) -> Response:
        query = parse_input(AvailabilityQuery, request.query_params)
        require_perm(request.access, perms.AVAILABILITY_READ, query["siteId"])
        return Response(
            search(
                site_id=query["siteId"],
                resource_type_id=query["resourceTypeId"],
                day=query["date"],
                resource_id=query.get("resourceId"),
            )
        )


class SiteHoursView(TenantAPIView):
    def get(self, request: Request, site_id: UUID) -> Response:
        require_perm(request.access, perms.SITE_READ, site_id)
        return Response(present_site_hours(site_id))

    def put(self, request: Request, site_id: UUID) -> Response:
        require_perm(request.access, perms.SITE_MANAGE, site_id)
        site = resources.get_location(site_id)
        service.set_weekly_hours(
            tenant_id=request.access.tenant_id,
            location_id=site.id,
            hours=build_input(SetOpeningHoursRequest, request.data),
        )
        return Response(present_site_hours(site_id))


class ResourceHoursView(TenantAPIView):
    """A resource's own hours replace its site's. DELETE goes back to the site's hours."""

    def get(self, request: Request, resource_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_READ)
        return Response(present_resource_hours(resource_id))

    def put(self, request: Request, resource_id: UUID) -> Response:
        resource = resources.get_resource(resource_id)
        require_perm(request.access, perms.RESOURCE_MANAGE, resource.location_id)
        service.set_weekly_hours(
            tenant_id=request.access.tenant_id,
            resource_id=resource.id,
            hours=build_input(SetOpeningHoursRequest, request.data),
        )
        return Response(present_resource_hours(resource_id))

    def delete(self, request: Request, resource_id: UUID) -> Response:
        resource = resources.get_resource(resource_id)
        require_perm(request.access, perms.RESOURCE_MANAGE, resource.location_id)
        service.clear_resource_hours(resource_id=resource.id)
        return Response(present_resource_hours(resource_id))


class ExceptionListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_somewhere(request.access, perms.SITE_READ)
        exceptions = service.list_exceptions_qs(
            location_id=uuid_param(request.query_params, "siteId"),
            resource_id=uuid_param(request.query_params, "resourceId"),
            resource_type_id=uuid_param(request.query_params, "resourceTypeId"),
            start=datetime_param(request.query_params, "from"),
            end=datetime_param(request.query_params, "to"),
        )
        return Response(paginate(exceptions, request.query_params, exceptions_json))

    def post(self, request: Request) -> Response:
        data = parse_input(CreateExceptionRequest, request.data)
        row, affected = booking.add_availability_exception(
            access=request.access,
            site_id=data.get("siteId"),
            resource_id=data.get("resourceId"),
            resource_type_id=data.get("resourceTypeId"),
            kind=data["kind"],
            start=data["start"],
            end=data["end"],
            reason_code=data.get("reasonCode"),
            note=data.get("note") or None,
        )
        return Response(
            {"exception": exception_json(row), "affectedBookings": affected},
            status=status.HTTP_201_CREATED,
        )


class ExceptionDetailView(TenantAPIView):
    def delete(self, request: Request, exception_id: UUID) -> Response:
        booking.delete_availability_exception(access=request.access, exception_id=exception_id)
        return Response(status=status.HTTP_204_NO_CONTENT)

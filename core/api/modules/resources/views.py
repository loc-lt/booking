from uuid import UUID

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm, require_somewhere
from kernel.pagination import paginate
from kernel.serializers import parse_input
from modules.booking import service as booking
from modules.config import service as config
from modules.resources import service
from modules.resources.presenters import (
    extra_json,
    extras_json,
    policy_version_json,
    present_resource_type,
    present_resource_types,
    resource_json,
    resources_json,
    site_json,
    sites_json,
)
from modules.resources.serializers import (
    AddFieldsRequest,
    BulkResourceActionRequest,
    CreateResourceRequest,
    CreateResourceTypeRequest,
    CreateSiteRequest,
    ExtraInput,
    ResourceListQuery,
    ResourceMoveRequest,
    RestoreVersionRequest,
    SetResourceTypeServicesRequest,
    UpdateResourceRequest,
    UpdateResourceTypeRequest,
    UpdateSiteRequest,
)


class SiteListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_somewhere(request.access, perms.SITE_READ)
        sites = service.list_locations_qs()
        return Response(paginate(sites, request.query_params, sites_json))

    def post(self, request: Request) -> Response:
        require_perm(request.access, perms.SITE_MANAGE)
        data = parse_input(CreateSiteRequest, request.data)
        row = service.create_location(
            tenant_id=request.access.tenant_id,
            code=data.get("code"),
            name=data["name"],
            timezone_name=data["timezone"],
            address=data["address"],
        )
        return Response(site_json(row), status=status.HTTP_201_CREATED)


class SiteDetailView(TenantAPIView):
    def get(self, request: Request, site_id: UUID) -> Response:
        require_perm(request.access, perms.SITE_READ, site_id)
        return Response(site_json(service.get_location(site_id)))

    def patch(self, request: Request, site_id: UUID) -> Response:
        require_perm(request.access, perms.SITE_MANAGE, site_id)
        data = parse_input(UpdateSiteRequest, request.data)
        row = service.update_location(
            location_id=site_id, name=data.get("name"), address=data.get("address")
        )
        return Response(site_json(row))


class SiteMoveView(TenantAPIView):
    """POST /sites/{id}/close | /reopen. Refused while the site has upcoming or running bookings."""

    move = ""

    def post(self, request: Request, site_id: UUID) -> Response:
        row = booking.move_site(access=request.access, site_id=site_id, move=self.move)
        return Response(site_json(row))


class SiteCloseView(SiteMoveView):
    move = "close"


class SiteReopenView(SiteMoveView):
    move = "reopen"


class ResourceTypeListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_READ)
        types = service.list_resource_types_qs()
        return Response(paginate(types, request.query_params, present_resource_types))

    def post(self, request: Request) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(CreateResourceTypeRequest, request.data)
        row = service.create_resource_type(
            tenant_id=request.access.tenant_id,
            key=data["key"],
            label=data["label"],
            fields=data["fields"],
            flow_config=data["flowConfig"],
            membership_id=request.access.membership_id,
            slot_minutes=data["slotMinutes"],
            booking_form_id=data.get("bookingFormId"),
        )
        return Response(present_resource_type(row), status=status.HTTP_201_CREATED)


class ResourceTypeDetailView(TenantAPIView):
    def delete(self, request: Request, resource_type_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        service.delete_resource_type(
            resource_type_id=resource_type_id, membership_id=request.access.membership_id
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    def get(self, request: Request, resource_type_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_READ)
        return Response(present_resource_type(service.get_resource_type(resource_type_id)))

    def patch(self, request: Request, resource_type_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(UpdateResourceTypeRequest, request.data)
        row = service.update_flow_config(
            resource_type_id=resource_type_id,
            base_version=data["baseVersion"],
            flow_config=data.get("flowConfig"),
            field_definitions=data.get("fields"),
            booking_form_data={key: data[key] for key in ("bookingFormId",) if key in data},
            base_updated_at=data.get("baseUpdatedAt"),
            membership_id=request.access.membership_id,
            label=data.get("label"),
            slot_minutes=data.get("slotMinutes"),
        )
        return Response(present_resource_type(row))


class ResourceTypeFieldsView(TenantAPIView):
    """POST /resource-types/{id}/fields: add fields, publish the new form."""

    def post(self, request: Request, resource_type_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(AddFieldsRequest, request.data)
        row = service.add_fields(
            resource_type_id=resource_type_id,
            fields=data["fields"],
            membership_id=request.access.membership_id,
        )
        return Response(present_resource_type(row))


class ResourceTypeFieldArchiveView(TenantAPIView):
    def post(self, request: Request, resource_type_id: UUID, key: str) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        row = service.archive_field(
            resource_type_id=resource_type_id, key=key, membership_id=request.access.membership_id
        )
        return Response(present_resource_type(row))


class ResourceTypeVersionsView(TenantAPIView):
    def get(self, request: Request, resource_type_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_TYPE_READ)
        service.get_resource_type(resource_type_id)
        versions = config.list_policy_versions(resource_type_id)
        return Response({"data": [policy_version_json(v) for v in versions]})


class ResourceTypeRestoreView(TenantAPIView):
    def post(self, request: Request, resource_type_id: UUID, version: int) -> Response:
        require_perm(request.access, perms.POLICY_PUBLISH)
        data = parse_input(RestoreVersionRequest, request.data)
        row = service.restore_policy_version(
            resource_type_id=resource_type_id,
            version=version,
            base_version=data["baseVersion"],
            membership_id=request.access.membership_id,
        )
        return Response(present_resource_type(row))


class ResourceListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.RESOURCE_READ)
        query = parse_input(ResourceListQuery, request.query_params)
        resources = service.list_resources_qs(
            resource_type_id=query.get("resourceTypeId"),
            location_id=query.get("siteId"),
            status=query.get("status"),
        )
        return Response(paginate(resources, request.query_params, resources_json))

    def post(self, request: Request) -> Response:
        data = parse_input(CreateResourceRequest, request.data)
        require_perm(request.access, perms.RESOURCE_MANAGE, location_id=data["siteId"])
        row = service.create_resource(
            tenant_id=request.access.tenant_id,
            resource_type_id=data["resourceTypeId"],
            location_id=data["siteId"],
            label=data["label"],
            custom_field_values=data["customFieldValues"],
            booking_form_data={
                key: data[key] for key in ("bookingFormId", "bookingFormMode") if key in data
            },
            membership_id=request.access.membership_id,
            capacity=data["capacity"],
            extra_ids=data["extraIds"],
            excluded_extra_ids=data["excludedExtraIds"],
        )
        return Response(resource_json(row), status=status.HTTP_201_CREATED)


class BulkResourceActionView(TenantAPIView):
    def post(self, request: Request) -> Response:
        require_somewhere(request.access, perms.RESOURCE_MANAGE)
        data = parse_input(BulkResourceActionRequest, request.data)
        return Response(
            service.bulk_resource_action(
                access=request.access,
                action=data["action"],
                resource_ids=data["resourceIds"],
                booking_form_data={
                    key: data[key] for key in ("bookingFormId", "bookingFormMode") if key in data
                },
            )
        )


class ResourceDetailView(TenantAPIView):
    def delete(self, request: Request, resource_id: UUID) -> Response:
        service.delete_resource(resource_id=resource_id, access=request.access)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def get(self, request: Request, resource_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_READ)
        return Response(resource_json(service.get_resource(resource_id)))

    def patch(self, request: Request, resource_id: UUID) -> Response:
        current = service.get_resource(resource_id)
        require_perm(request.access, perms.RESOURCE_MANAGE, current.location_id)
        data = parse_input(UpdateResourceRequest, request.data)
        row = service.update_resource(
            resource_id=resource_id,
            location_id=data.get("siteId"),
            capacity=data.get("capacity"),
            base_updated_at=data.get("baseUpdatedAt"),
            access=request.access,
            label=data.get("label"),
            custom_field_values=data.get("customFieldValues"),
            booking_form_data={
                key: data[key] for key in ("bookingFormId", "bookingFormMode") if key in data
            },
            extra_ids=data.get("extraIds"),
            excluded_extra_ids=data.get("excludedExtraIds"),
            membership_id=request.access.membership_id,
        )
        return Response(resource_json(row))


class ResourceMoveView(TenantAPIView):
    """POST /resources/{id}/maintenance | /activate | /deactivate. Returns the resource and
    the open bookings still on it, for an admin to decide about (nothing is auto-cancelled)."""

    move = ""

    def post(self, request: Request, resource_id: UUID) -> Response:
        data = parse_input(ResourceMoveRequest, request.data)
        row, affected = booking.move_resource(
            access=request.access,
            resource_id=resource_id,
            move=self.move,
            reason=data.get("reason") or None,
        )
        return Response({"resource": resource_json(row), "affectedBookings": affected})


class ResourceMaintenanceView(ResourceMoveView):
    move = "maintenance"


class ResourceActivateView(ResourceMoveView):
    move = "activate"


class ResourceDeactivateView(ResourceMoveView):
    move = "deactivate"


class ExtraListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        require_perm(request.access, perms.RESOURCE_READ)
        return Response(paginate(service.list_extras_qs(), request.query_params, extras_json))

    def post(self, request: Request) -> Response:
        data = parse_input(ExtraInput, request.data)
        require_perm(request.access, perms.RESOURCE_MANAGE, data["siteId"])
        row = service.save_extra(
            tenant_id=request.access.tenant_id,
            data=data,
            membership_id=request.access.membership_id,
        )
        return Response(extra_json(row), status=status.HTTP_201_CREATED)


class ExtraDetailView(TenantAPIView):
    def patch(self, request: Request, extra_id: UUID) -> Response:
        row = service.get_extra(extra_id)
        require_perm(request.access, perms.RESOURCE_MANAGE, row.location_id)
        data = parse_input(ExtraInput, request.data)
        row = service.save_extra(
            tenant_id=request.access.tenant_id,
            data=data,
            membership_id=request.access.membership_id,
            extra_id=extra_id,
        )
        return Response(extra_json(row))


class ResourceTypeServicesView(TenantAPIView):
    def get(self, request: Request, resource_type_id: UUID, site_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_READ, site_id)
        return Response(service.get_type_services(resource_type_id, site_id))

    def put(self, request: Request, resource_type_id: UUID, site_id: UUID) -> Response:
        require_perm(request.access, perms.RESOURCE_MANAGE, site_id)
        data = parse_input(SetResourceTypeServicesRequest, request.data)
        return Response(
            service.set_type_services(
                resource_type_id=resource_type_id,
                location_id=site_id,
                extra_ids=data["extraIds"],
                base_version=data["baseVersion"],
                membership_id=request.access.membership_id,
            )
        )

from rest_framework import status
from rest_framework.response import Response

from kernel import permissions as perms
from kernel.access import TenantAPIView, require_perm
from kernel.pagination import paginate
from kernel.serializers import parse_input
from modules.config import service as config
from modules.resources import service
from modules.resources.serializers import (
    BookingFormInput,
    PublishBookingFormRequest,
    UpdateBookingFormRequest,
)


class BookingFormListView(TenantAPIView):
    def get(self, request):
        require_perm(request.access, perms.RESOURCE_TYPE_READ)
        return Response(
            paginate(config.booking_forms_qs(), request.query_params, service.booking_forms_json)
        )

    def post(self, request):
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(BookingFormInput, request.data)
        row = service.save_booking_form(
            tenant_id=request.access.tenant_id,
            data=data,
            membership_id=request.access.membership_id,
        )
        return Response(service.booking_forms_json([row])[0], status=status.HTTP_201_CREATED)


class BookingFormDetailView(TenantAPIView):
    def get(self, request, form_id):
        require_perm(request.access, perms.RESOURCE_TYPE_READ)
        return Response(service.booking_forms_json([config.get_booking_form(form_id)])[0])

    def patch(self, request, form_id):
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(UpdateBookingFormRequest, request.data)
        row = service.save_booking_form(
            tenant_id=request.access.tenant_id,
            form_id=form_id,
            data=data,
            membership_id=request.access.membership_id,
        )
        return Response(service.booking_forms_json([row])[0])

    def delete(self, request, form_id):
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        service.delete_booking_form(form_id=form_id, membership_id=request.access.membership_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class BookingFormPublishView(TenantAPIView):
    def post(self, request, form_id):
        require_perm(request.access, perms.RESOURCE_TYPE_MANAGE)
        data = parse_input(PublishBookingFormRequest, request.data)
        row = service.publish_booking_form(
            form_id=form_id,
            base_version=data["baseVersion"],
            membership_id=request.access.membership_id,
        )
        return Response(service.booking_forms_json([row])[0])


class ResourceBookingFormView(TenantAPIView):
    def get(self, request, resource_id):
        require_perm(request.access, perms.RESOURCE_READ)
        return Response(service.resolved_booking_form(service.get_resource(resource_id)))

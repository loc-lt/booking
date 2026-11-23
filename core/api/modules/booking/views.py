from collections.abc import Callable
from typing import Any
from uuid import UUID

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

from kernel.access import TenantAPIView, ThrottledPublicAPIView
from kernel.idempotency import HEADER, run_idempotent
from kernel.pagination import paginate
from kernel.serializers import build_input, parse_input
from modules.booking import service
from modules.booking.presenters import (
    check_in_token_json,
    present_booking,
    present_bookings,
    series_cancel_json,
    series_json,
    upcoming_summary_json,
)
from modules.booking.serializers import (
    BookingListQuery,
    CheckInTokenRequest,
    CreateBookingRequest,
    CreateBookingSeriesRequest,
    PreviewBookingRequest,
    RejectBookingRequest,
)


class BookingListView(TenantAPIView):
    def get(self, request: Request) -> Response:
        filters = build_input(BookingListQuery, request.query_params)
        queryset = service.list_bookings(access=request.access, filters=filters)
        return Response(paginate(queryset, request.query_params, present_bookings))

    def post(self, request: Request) -> Response:
        def handle() -> Response:
            booking = service.create_booking(
                access=request.access, req=build_input(CreateBookingRequest, request.data)
            )
            return Response(present_booking(booking), status=status.HTTP_201_CREATED)

        return run_idempotent(
            tenant_id=request.access.tenant_id,
            membership_id=request.access.membership_id,
            key=request.headers.get(HEADER),
            endpoint="POST /bookings",
            body=request.data,
            handler=handle,
        )


class BookingPreviewView(TenantAPIView):
    """POST /bookings/preview: pipeline steps 1-6 as a dry run. Saves nothing."""

    def post(self, request: Request) -> Response:
        req = build_input(PreviewBookingRequest, request.data)
        return Response(service.preview_booking(access=request.access, req=req))


class BookingDetailView(TenantAPIView):
    def get(self, request: Request, booking_id: UUID) -> Response:
        booking = service.get_booking(access=request.access, booking_id=booking_id)
        return Response(present_booking(booking))


class BookingActionView(TenantAPIView):
    """POST /bookings/{id}/<action>: one lifecycle move, no body. Subclasses name the move."""

    perform: Callable[..., Any]

    def post(self, request: Request, booking_id: UUID) -> Response:
        booking = self.perform(access=request.access, booking_id=booking_id)
        return Response(present_booking(booking))


class BookingApproveView(BookingActionView):
    perform = staticmethod(service.approve)


class BookingCheckInView(BookingActionView):
    perform = staticmethod(service.check_in)


class BookingCancelView(BookingActionView):
    perform = staticmethod(service.cancel)


class BookingCheckOutView(BookingActionView):
    perform = staticmethod(service.check_out)


class BookingCompleteView(BookingActionView):
    perform = staticmethod(service.complete)


class BookingNoShowView(BookingActionView):
    perform = staticmethod(service.mark_no_show)


class BookingRejectView(TenantAPIView):
    def post(self, request: Request, booking_id: UUID) -> Response:
        data = parse_input(RejectBookingRequest, request.data)
        booking = service.reject(
            access=request.access, booking_id=booking_id, reason=data["reason"]
        )
        return Response(present_booking(booking))


class BookingSeriesView(TenantAPIView):
    """POST /bookings/series: one request that repeats. Idempotent like POST /bookings."""

    def post(self, request: Request) -> Response:
        def handle() -> Response:
            result = service.create_series(
                access=request.access, req=build_input(CreateBookingSeriesRequest, request.data)
            )
            return Response(series_json(result), status=status.HTTP_201_CREATED)

        return run_idempotent(
            tenant_id=request.access.tenant_id,
            membership_id=request.access.membership_id,
            key=request.headers.get(HEADER),
            endpoint="POST /bookings/series",
            body=request.data,
            handler=handle,
        )


class BookingSeriesCancelView(TenantAPIView):
    def post(self, request: Request, series_id: UUID) -> Response:
        result = service.cancel_series(access=request.access, series_id=series_id)
        return Response(series_cancel_json(result))


class BookingCheckInTokenView(TenantAPIView):
    def post(self, request: Request, booking_id: UUID) -> Response:
        issued = service.issue_check_in_token(access=request.access, booking_id=booking_id)
        return Response(check_in_token_json(issued))


class CheckInView(ThrottledPublicAPIView):
    """POST /check-in: a kiosk, scanner or door presents a check-in token. No JWT and no
    X-Tenant-Id: the signed token names the tenant and the booking."""

    def post(self, request: Request) -> Response:
        data = parse_input(CheckInTokenRequest, request.data)
        return Response(present_booking(service.check_in_with_token(token=data["token"])))


class BookingUpcomingSummaryView(TenantAPIView):
    def get(self, request: Request) -> Response:
        return Response(upcoming_summary_json(service.upcoming_summary(access=request.access)))

import {
	type Booking,
	type FieldDefinition,
	useApproveBooking,
	useCheckInBooking,
	useRejectBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	BookingDetailsPanel,
	BookingTimeline,
	getErrorCode,
	renderBookingActor,
} from '@booking-core/booking-ui';

export function ApprovalDetailPanel({
	booking,
	fields,
	onChanged,
	resourceLabel,
}: {
	booking: Booking;
	fields: FieldDefinition[];
	onChanged: () => void;
	resourceLabel: string;
}) {
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();
	const checkInBooking = useCheckInBooking();

	const mutationError = approveBooking.error ?? rejectBooking.error ?? checkInBooking.error;

	function handleApprove() {
		approveBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_approved', { resourceTypeId: booking.resourceTypeId });
					onChanged();
				},
			},
		);
	}

	function handleReject(reason: string) {
		rejectBooking.mutate(
			{ bookingId: booking.id, data: { reason } },
			{
				onSuccess: () => {
					trackEvent('booking_rejected', { resourceTypeId: booking.resourceTypeId });
					onChanged();
				},
			},
		);
	}

	function handleCheckIn() {
		checkInBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_checked_in', { resourceTypeId: booking.resourceTypeId });
					onChanged();
				},
			},
		);
	}

	return (
		<div className='flex flex-col gap-6'>
			<BookingDetailsPanel
				booking={booking}
				error={
					mutationError && (
						<p className='text-destructive text-sm'>
							Couldn't update the booking ({getErrorCode(mutationError)}).
						</p>
					)
				}
				fields={fields}
				isApproving={approveBooking.isPending}
				isCheckingIn={checkInBooking.isPending}
				isRejecting={rejectBooking.isPending}
				onApprove={handleApprove}
				onCheckIn={handleCheckIn}
				onReject={handleReject}
				resourceLabel={resourceLabel}
			/>

			<div className='border-border flex flex-col gap-3 border-t pt-4'>
				<h4 className='text-sm font-medium'>Timeline</h4>
				<BookingTimeline history={booking.history} renderActor={renderBookingActor(booking)} />
			</div>
		</div>
	);
}

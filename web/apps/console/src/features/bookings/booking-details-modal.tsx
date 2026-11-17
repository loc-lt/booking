import {
	type Booking,
	type FieldDefinition,
	useApproveBooking,
	useCancelBooking,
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
import { Modal } from '@booking-core/ui';
import { BookingPaymentSummary } from '../payments';
import { canCancelFromConsole } from './can-cancel-from-console';

export function BookingDetailsModal({
	booking,
	fields,
	onChanged,
	onOpenChange,
	open,
	resourceLabel,
}: {
	booking: Booking;
	fields: FieldDefinition[];
	onChanged: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	resourceLabel: string;
}) {
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();
	const checkInBooking = useCheckInBooking();
	const cancelBooking = useCancelBooking();

	const mutationError =
		approveBooking.error ?? rejectBooking.error ?? checkInBooking.error ?? cancelBooking.error;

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

	function handleCancel() {
		cancelBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_cancelled', { resourceTypeId: booking.resourceTypeId });
					onChanged();
				},
			},
		);
	}

	return (
		<Modal onOpenChange={onOpenChange} open={open} title={resourceLabel}>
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
					isCancelling={cancelBooking.isPending}
					isCheckingIn={checkInBooking.isPending}
					isRejecting={rejectBooking.isPending}
					onApprove={handleApprove}
					onCancel={canCancelFromConsole(booking.status) ? handleCancel : undefined}
					onCheckIn={handleCheckIn}
					onReject={handleReject}
					resourceLabel={resourceLabel}
				/>

				{booking.paymentId ? (
					<BookingPaymentSummary onBookingChanged={onChanged} paymentId={booking.paymentId} />
				) : null}

				<div className='border-border flex flex-col gap-3 border-t pt-4'>
					<h4 className='text-sm font-medium'>Timeline</h4>
					<BookingTimeline history={booking.history} renderActor={renderBookingActor(booking)} />
				</div>
			</div>
		</Modal>
	);
}

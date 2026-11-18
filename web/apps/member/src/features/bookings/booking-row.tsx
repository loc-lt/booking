import {
	ApiError,
	type Booking,
	useCancelBooking,
	useCheckInBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	BookingCard,
	BookingTimeline,
	isCancelOpen,
	renderBookingActor,
} from '@booking-core/booking-ui';
import { Button, ConfirmationModal, Icon } from '@booking-core/ui';
import { useState } from 'react';
import { canSelfCheckIn } from './can-self-check-in';

export function BookingRow({
	booking,
	resourceLabel,
	expanded,
	onToggle,
	onChanged,
}: {
	booking: Booking;
	resourceLabel: string;
	expanded: boolean;
	onToggle: () => void;
	onChanged: () => void;
}) {
	const [confirmingCancel, setConfirmingCancel] = useState(false);
	const cancelBooking = useCancelBooking();
	const checkInBooking = useCheckInBooking();

	const canCheckIn = canSelfCheckIn(booking, new Date());
	const canCancel = isCancelOpen(booking, new Date());
	const error = checkInBooking.error ?? cancelBooking.error;

	function handleCancel() {
		cancelBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_cancelled', { resourceTypeId: booking.resourceTypeId });
					setConfirmingCancel(false);
					onChanged();
				},
			},
		);
	}

	return (
		<div className='flex flex-col gap-2'>
			<BookingCard
				booking={booking}
				resourceLabel={resourceLabel}
				onClick={onToggle}
				actions={
					<div className='flex gap-2'>
						{canCheckIn && (
							<Button
								type='button'
								size='sm'
								variant='outline'
								disabled={checkInBooking.isPending}
								onClick={(event) => {
									event.stopPropagation();
									checkInBooking.mutate(
										{ bookingId: booking.id },
										{
											onSuccess: () => {
												trackEvent('booking_checked_in', {
													resourceTypeId: booking.resourceTypeId,
												});
												onChanged();
											},
										},
									);
								}}
							>
								<Icon name='LogIn' />
								Check in
							</Button>
						)}
						{canCancel && (
							<Button
								type='button'
								size='sm'
								variant='ghost'
								disabled={cancelBooking.isPending}
								onClick={(event) => {
									event.stopPropagation();
									setConfirmingCancel(true);
								}}
							>
								<Icon name='Ban' />
								Cancel
							</Button>
						)}
					</div>
				}
			/>
			<ConfirmationModal
				cancelLabel='Keep booking'
				confirmLabel='Cancel booking'
				dangerous
				description='The member will need to book again if they still need the resource.'
				isConfirming={cancelBooking.isPending}
				onConfirm={handleCancel}
				onOpenChange={setConfirmingCancel}
				open={confirmingCancel}
				title='Cancel booking?'
			/>
			{error && (
				<p className='text-destructive text-sm'>
					Couldn't update the booking ({error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'}
					).
				</p>
			)}
			{expanded && (
				<div className='pl-4'>
					<BookingTimeline history={booking.history} renderActor={renderBookingActor(booking)} />
				</div>
			)}
		</div>
	);
}

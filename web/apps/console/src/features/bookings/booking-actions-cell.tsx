import {
	ApiError,
	type Booking,
	useApproveBooking,
	useRejectBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { Button, ClearableInput, ConfirmationModal, Icon, IconButton } from '@booking-core/ui';
import { useState } from 'react';

export function BookingActionsCell({
	booking,
	onChanged,
	onView,
}: {
	booking: Booking;
	onChanged: () => void;
	onView: () => void;
}) {
	const [approving, setApproving] = useState(false);
	const [rejecting, setRejecting] = useState(false);
	const [reason, setReason] = useState('');
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();
	const error = approveBooking.error ?? rejectBooking.error;
	const needsApproval = booking.status === 'pending_approval';

	function handleApprove() {
		approveBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_approved', { resourceTypeId: booking.resourceTypeId });
					setApproving(false);
					onChanged();
				},
			},
		);
	}

	function handleReject() {
		rejectBooking.mutate(
			{ bookingId: booking.id, data: { reason } },
			{
				onSuccess: () => {
					trackEvent('booking_rejected', { resourceTypeId: booking.resourceTypeId });
					setRejecting(false);
					setReason('');
					onChanged();
				},
			},
		);
	}

	return (
		<div className='flex flex-col items-end gap-1'>
			<div className='flex items-center justify-end gap-1'>
				{needsApproval && (
					<>
						<Button
							disabled={approveBooking.isPending}
							onClick={() => setApproving(true)}
							size='sm'
							type='button'
						>
							<Icon name='Check' />
							Approve
						</Button>
						<Button
							disabled={rejectBooking.isPending}
							onClick={() => setRejecting(true)}
							size='sm'
							type='button'
							variant='outline'
						>
							<Icon name='X' />
							Reject
						</Button>
					</>
				)}
				<IconButton icon='Eye' label='View details' onClick={onView} variant='ghost' />
			</div>

			{error && (
				<p className='text-destructive text-xs'>
					Couldn't update the booking ({error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'}).
				</p>
			)}

			<ConfirmationModal
				cancelLabel='Cancel'
				confirmLabel='Approve'
				description='This confirms the booking for the member.'
				isConfirming={approveBooking.isPending}
				onConfirm={handleApprove}
				onOpenChange={setApproving}
				open={approving}
				title='Approve booking'
			/>

			<ConfirmationModal
				cancelLabel='Cancel'
				confirmDisabled={!reason.trim()}
				confirmLabel='Reject'
				dangerous
				isConfirming={rejectBooking.isPending}
				onConfirm={handleReject}
				onOpenChange={setRejecting}
				open={rejecting}
				title='Reject booking'
			>
				<ClearableInput
					clearLabel='Clear'
					onChange={(e) => setReason(e.target.value)}
					onClear={() => setReason('')}
					placeholder='Reason shown to the member'
					value={reason}
				/>
			</ConfirmationModal>
		</div>
	);
}

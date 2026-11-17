import {
	ApiError,
	type Booking,
	getGetPaymentQueryKey,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useCompleteBooking,
	useGetPayment,
	useMarkBookingNoShow,
	useRejectBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { getErrorCode, getErrorDetail } from '@booking-core/booking-ui';
import { Button, ClearableInput, ConfirmationModal, Icon, IconButton } from '@booking-core/ui';
import { useState } from 'react';
import { canCancelFromConsole } from './can-cancel-from-console';
import { canCheckInFromConsole } from './can-check-in-from-console';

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
	const [cancelling, setCancelling] = useState(false);
	const [reason, setReason] = useState('');
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();
	const checkInBooking = useCheckInBooking();
	const completeBooking = useCompleteBooking();
	const noShowBooking = useMarkBookingNoShow();
	const cancelBooking = useCancelBooking();
	const error =
		approveBooking.error ??
		rejectBooking.error ??
		checkInBooking.error ??
		completeBooking.error ??
		noShowBooking.error ??
		cancelBooking.error;
	const needsApproval = booking.status === 'pending_approval';
	const canCheckIn = canCheckInFromConsole(booking, new Date());
	const canComplete = booking.status === 'checked_in';
	const requiresPaymentToComplete =
		canComplete && booking.appliedConfig.payment?.mode === 'complete';
	const paymentQuery = useGetPayment(booking.paymentId ?? '', {
		query: {
			queryKey: getGetPaymentQueryKey(booking.paymentId),
			enabled: requiresPaymentToComplete && Boolean(booking.paymentId),
			staleTime: 0,
			refetchOnWindowFocus: true,
			refetchInterval: requiresPaymentToComplete && booking.paymentId ? 5000 : false,
		},
	});
	const paymentBlocksCompletion =
		requiresPaymentToComplete &&
		(!booking.paymentId || paymentQuery.isError || paymentQuery.data?.status !== 'paid');
	const canMarkNoShow = booking.status === 'confirmed';
	const canCancel = canCancelFromConsole(booking.status);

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

	function handleComplete() {
		if (paymentBlocksCompletion) return;
		completeBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_completed', { resourceTypeId: booking.resourceTypeId });
					onChanged();
				},
			},
		);
	}

	function handleNoShow() {
		noShowBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_no_show', { resourceTypeId: booking.resourceTypeId });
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
					setCancelling(false);
					onChanged();
				},
			},
		);
	}

	return (
		<div className='flex flex-col items-end gap-1'>
			<div className='flex flex-wrap items-center justify-end gap-1'>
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
				{canCheckIn && (
					<Button
						disabled={checkInBooking.isPending}
						onClick={handleCheckIn}
						size='sm'
						type='button'
						variant='outline'
					>
						<Icon isLoading={checkInBooking.isPending} name='LogIn' />
						Check in
					</Button>
				)}
				{canComplete && (
					<Button
						disabled={completeBooking.isPending || paymentBlocksCompletion}
						onClick={handleComplete}
						size='sm'
						type='button'
						variant='outline'
					>
						<Icon isLoading={completeBooking.isPending} name='CheckCheck' />
						Complete
					</Button>
				)}
				{canMarkNoShow && (
					<Button
						disabled={noShowBooking.isPending}
						onClick={handleNoShow}
						size='sm'
						type='button'
						variant='outline'
					>
						<Icon isLoading={noShowBooking.isPending} name='UserX' />
						No-show
					</Button>
				)}
				{canCancel && (
					<Button
						disabled={cancelBooking.isPending}
						onClick={() => setCancelling(true)}
						size='sm'
						type='button'
						variant='ghost'
					>
						<Icon name='Ban' />
						Cancel
					</Button>
				)}
				<IconButton icon='Eye' label='View details' onClick={onView} variant='ghost' />
			</div>

			{paymentBlocksCompletion && (
				<p className='text-muted-foreground text-xs'>
					{!booking.paymentId
						? 'Payment record missing. Completion is blocked.'
						: paymentQuery.isError
							? `Couldn't verify payment (${getErrorCode(paymentQuery.error)}).`
							: paymentQuery.isPending
								? 'Checking payment…'
								: 'Payment required before completion. Open details to view payment.'}
				</p>
			)}

			{error && (
				<p className='text-destructive text-xs'>
					{getErrorDetail(error) ??
						`Couldn't update the booking (${error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'}).`}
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

			<ConfirmationModal
				cancelLabel='Keep booking'
				confirmLabel='Cancel booking'
				dangerous
				description='The member will need to book again if they still need the resource.'
				isConfirming={cancelBooking.isPending}
				onConfirm={handleCancel}
				onOpenChange={setCancelling}
				open={cancelling}
				title='Cancel booking?'
			/>
		</div>
	);
}

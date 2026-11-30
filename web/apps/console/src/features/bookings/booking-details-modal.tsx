import {
	getGetBookingQueryKey,
	useApproveBooking,
	useCancelBooking,
	useCheckInBooking,
	useGetBooking,
	useListResources,
	useListResourceTypes,
	useRejectBooking,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	BookingDetailsPanel,
	BookingTimeline,
	getErrorCode,
	hasAvailableBookingActions,
	renderBookingActor,
} from '@booking-core/booking-ui';
import { FieldValueView } from '@booking-core/custom-fields';
import { Card, CardContent, CardHeader, CardTitle, Modal, Skeleton } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CollapsibleSection } from '../../components/collapsible-section';
import { BookingPaymentSummary } from '../payments';
import { BookingFacts } from './booking-facts';
import { BookingPolicies } from './booking-policies';
import { canCancelFromConsole } from './can-cancel-from-console';
import { MemberUpcomingBookings } from './member-upcoming-bookings';

export function BookingDetailsModal({
	bookingId,
	onChanged,
	onOpenChange,
	open,
}: {
	bookingId: string;
	onChanged: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	// A click on one of the member's other bookings swaps the modal to show
	// that one instead, without closing it — this is the id actually shown.
	const [activeBookingId, setActiveBookingId] = useState(bookingId);

	const queryClient = useQueryClient();
	const bookingQuery = useGetBooking(activeBookingId);
	const resourcesQuery = useListResources();
	const resourceTypesQuery = useListResourceTypes();
	const approveBooking = useApproveBooking();
	const rejectBooking = useRejectBooking();
	const checkInBooking = useCheckInBooking();
	const cancelBooking = useCancelBooking();

	const booking = bookingQuery.data;
	const resourceLabel = resourcesQuery.data?.data.find(
		(resource) => resource.id === booking?.resourceId,
	)?.label;
	const fields =
		booking?.formSnapshot?.fields ??
		resourceTypesQuery.data?.data.find((type) => type.id === booking?.resourceTypeId)?.fields ??
		[];

	const mutationError =
		approveBooking.error ?? rejectBooking.error ?? checkInBooking.error ?? cancelBooking.error;
	const onCancel = booking && canCancelFromConsole(booking.status) ? handleCancel : undefined;

	function handleChanged() {
		queryClient.invalidateQueries({ queryKey: getGetBookingQueryKey(activeBookingId) });
		onChanged();
	}

	function handleApprove() {
		if (!booking) return;
		approveBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_approved', { resourceTypeId: booking.resourceTypeId });
					handleChanged();
				},
			},
		);
	}

	function handleReject(reason: string) {
		if (!booking) return;
		rejectBooking.mutate(
			{ bookingId: booking.id, data: { reason } },
			{
				onSuccess: () => {
					trackEvent('booking_rejected', { resourceTypeId: booking.resourceTypeId });
					handleChanged();
				},
			},
		);
	}

	function handleCheckIn() {
		if (!booking) return;
		checkInBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_checked_in', { resourceTypeId: booking.resourceTypeId });
					handleChanged();
				},
			},
		);
	}

	function handleCancel() {
		if (!booking) return;
		cancelBooking.mutate(
			{ bookingId: booking.id },
			{
				onSuccess: () => {
					trackEvent('booking_cancelled', { resourceTypeId: booking.resourceTypeId });
					handleChanged();
				},
			},
		);
	}

	return (
		<Modal
			contentClassName='max-h-[calc(100vh-4rem)] overflow-y-auto sm:max-w-4xl'
			onOpenChange={onOpenChange}
			open={open}
			title={resourceLabel ?? 'Booking'}
		>
			{bookingQuery.isPending && (
				<div className='flex flex-col gap-2'>
					<Skeleton className='h-24 w-full' />
					<Skeleton className='h-24 w-full' />
				</div>
			)}

			{bookingQuery.error && (
				<p className='text-destructive text-sm'>
					Couldn't load the booking ({getErrorCode(bookingQuery.error)}).
				</p>
			)}

			{booking && (
				<div className='flex flex-col gap-6'>
					<div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
						<div className='flex flex-col gap-4'>
							<Card>
								<CardContent>
									<BookingFacts booking={booking} resourceLabel={resourceLabel ?? 'Resource'} />
								</CardContent>
							</Card>

							{fields.length > 0 && (
								<Card>
									<CardHeader>
										<CardTitle>Custom fields</CardTitle>
									</CardHeader>
									<CardContent className='flex flex-col gap-1.5'>
										{fields.map((field) => (
											<FieldValueView
												field={field}
												key={field.key}
												value={booking.customFieldValues[field.key]}
											/>
										))}
									</CardContent>
								</Card>
							)}
						</div>

						<div className='flex flex-col gap-4'>
							{booking.paymentId ? (
								<BookingPaymentSummary
									onBookingChanged={handleChanged}
									paymentId={booking.paymentId}
								/>
							) : null}

							<MemberUpcomingBookings booking={booking} onSelectBooking={setActiveBookingId} />

							<BookingPolicies config={booking.appliedConfig} />

							<Card>
								<CollapsibleSection
									bare
									summary={`${booking.history.length} ${booking.history.length === 1 ? 'entry' : 'entries'}`}
									title='History'
								>
									<BookingTimeline
										history={booking.history}
										renderActor={renderBookingActor(booking)}
									/>
								</CollapsibleSection>
							</Card>
						</div>
					</div>

					{hasAvailableBookingActions(booking, {
						onApprove: handleApprove,
						onCancel,
						onCheckIn: handleCheckIn,
						onReject: handleReject,
					}) && (
						<div className='flex justify-end border-t pt-4'>
							<div className='w-full sm:max-w-xs'>
								<BookingDetailsPanel
									booking={booking}
									error={
										mutationError && (
											<p className='text-destructive text-sm'>
												Couldn't update the booking ({getErrorCode(mutationError)}).
											</p>
										)
									}
									hideFields
									hideHeader
									isApproving={approveBooking.isPending}
									isCancelling={cancelBooking.isPending}
									isCheckingIn={checkInBooking.isPending}
									isRejecting={rejectBooking.isPending}
									onApprove={handleApprove}
									onCancel={onCancel}
									onCheckIn={handleCheckIn}
									onReject={handleReject}
								/>
							</div>
						</div>
					)}
				</div>
			)}
		</Modal>
	);
}

import { type Booking, useListBookings, useListResources } from '@booking-core/api-client';
import { BookingStatusBadge, formatTimeRange, getErrorCode } from '@booking-core/booking-ui';
import { Card, Skeleton } from '@booking-core/ui';
import { useState } from 'react';
import { CollapsibleSection } from '../../components/collapsible-section';

const RELEASED_STATUSES = new Set(['cancelled', 'rejected', 'expired']);
const SHOWN_LIMIT = 5;

/** The member's other upcoming bookings — click one to open it; spots double-booking when reviewing one. */
export function MemberUpcomingBookings({
	booking,
	onSelectBooking,
}: {
	booking: Booking;
	onSelectBooking: (bookingId: string) => void;
}) {
	// Pinned on mount: a ticking `new Date()` would change the query key every render.
	const [from] = useState(() => new Date().toISOString());
	const bookingsQuery = useListBookings({ memberId: booking.memberId, from });
	const resourcesQuery = useListResources();
	const resourceLabelsById = new Map(
		(resourcesQuery.data?.data ?? []).map((resource) => [resource.id, resource.label]),
	);

	const upcoming = (bookingsQuery.data?.data ?? [])
		.filter((entry) => entry.id !== booking.id && !RELEASED_STATUSES.has(entry.status))
		.sort((a, b) => a.start.localeCompare(b.start));
	const hiddenCount = Math.max(0, upcoming.length - SHOWN_LIMIT);

	return (
		<Card>
			<CollapsibleSection
				bare
				summary={bookingsQuery.data ? `${upcoming.length} upcoming` : '…'}
				title="Member's bookings"
			>
				{bookingsQuery.isPending && <Skeleton className='h-12 w-full' />}
				{bookingsQuery.error && (
					<p className='text-destructive text-sm'>
						Couldn't load the member's bookings ({getErrorCode(bookingsQuery.error)}).
					</p>
				)}
				{bookingsQuery.data && upcoming.length === 0 && (
					<p className='text-muted-foreground text-sm'>No other upcoming bookings.</p>
				)}
				{bookingsQuery.data && upcoming.length > 0 && (
					<ol className='flex flex-col'>
						{upcoming.slice(0, SHOWN_LIMIT).map((entry) => (
							<li key={entry.id}>
								<button
									className='hover:bg-muted flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left text-sm'
									onClick={() => onSelectBooking(entry.id)}
									type='button'
								>
									<span className='font-medium hover:underline'>
										{resourceLabelsById.get(entry.resourceId) ?? 'Resource'}
									</span>
									<span className='text-muted-foreground'>
										{formatTimeRange(entry.start, entry.end)}
									</span>
									<BookingStatusBadge status={entry.status} />
								</button>
							</li>
						))}
						{hiddenCount > 0 && (
							<li className='text-muted-foreground px-2 text-xs'>…and {hiddenCount} more</li>
						)}
					</ol>
				)}
			</CollapsibleSection>
		</Card>
	);
}

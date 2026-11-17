import { type Booking, useListResourceTypes, useListSites } from '@booking-core/api-client';
import {
	BookingStatusBadge,
	formatDate,
	formatDateTime,
	formatTime,
} from '@booking-core/booking-ui';
import type { ReactNode } from 'react';
import { formatDuration, formatWaitingTime } from './durations';

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className='flex flex-col gap-1'>
			<dt className='text-muted-foreground text-xs'>{label}</dt>
			<dd>{children}</dd>
		</div>
	);
}

/** The at-a-glance summary at the top of the booking details modal. */
export function BookingFacts({
	booking,
	resourceLabel,
}: {
	booking: Booking;
	resourceLabel: string;
}) {
	const sitesQuery = useListSites({ limit: 100 });
	const resourceTypesQuery = useListResourceTypes();
	const siteLabel = sitesQuery.data?.data.find((site) => site.id === booking.siteId)?.name;
	const typeLabel = resourceTypesQuery.data?.data.find(
		(type) => type.id === booking.resourceTypeId,
	)?.label;

	return (
		<dl className='grid grid-cols-2 gap-x-4 gap-y-3 text-sm'>
			<Fact label='Date'>{formatDate(booking.start)}</Fact>
			<Fact label='Time'>
				{formatTime(booking.start)} – {formatTime(booking.end)} ·{' '}
				{formatDuration(booking.start, booking.end)}
			</Fact>
			<Fact label='Site'>{siteLabel ?? '—'}</Fact>
			<Fact label='Resource type'>{typeLabel ?? '—'}</Fact>
			<Fact label='Resource'>{resourceLabel}</Fact>
			<Fact label='Member'>
				<span className='font-mono text-xs' title={booking.memberId}>
					{booking.memberId.slice(0, 8)}…
				</span>
			</Fact>
			<Fact label='Requested'>
				{formatDateTime(booking.createdAt)} · {formatWaitingTime(booking.createdAt, new Date())} ago
			</Fact>
			<Fact label='Status'>
				<BookingStatusBadge status={booking.status} />
			</Fact>
		</dl>
	);
}

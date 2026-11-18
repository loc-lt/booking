import type { Actor, BookingHistoryEntry, BookingStatus } from '@booking-core/api-client';
import type { ReactNode } from 'react';
import { BOOKING_STATUS_LABELS } from './booking-status-badge';
import { formatDateTime } from './format-date-time';

function defaultRenderActor(actor: Actor): ReactNode {
	return actor.type === 'system' ? 'System' : 'Member';
}

/**
 * `defaultRenderActor` alone can't tell a member's own action (e.g.
 * self-check-in) from an operator acting on their booking (e.g. a console
 * approve/reject) — both are `actor.type === 'user'`. Pass this as
 * `renderActor` wherever the booking is in scope so the two render as
 * "Member" vs "Staff" instead of both saying "Member".
 */
export function renderBookingActor(booking: { memberId: string }) {
	return (actor: Actor): ReactNode => {
		if (actor.type === 'system') return 'System';
		return actor.id === booking.memberId ? 'Member' : 'Staff';
	};
}

export interface BookingTimelineProps {
	history: BookingHistoryEntry[];
	/** Override one or more default status labels, e.g. to match a tenant's renamed statuses. */
	labels?: Partial<Record<BookingStatus, string>>;
	/** Defaults to "Member" / "System"; override to resolve an actor's id to a real name. */
	renderActor?: (actor: Actor) => ReactNode;
	/** Defaults to the entry's own `reason` field (e.g. a rejection's reason); override to source it from elsewhere instead. */
	getReason?: (entry: BookingHistoryEntry, index: number) => ReactNode;
	emptyState?: ReactNode;
}

export function BookingTimeline({
	history,
	labels,
	renderActor = defaultRenderActor,
	getReason,
	emptyState = <p className='text-muted-foreground text-sm'>No history yet.</p>,
}: BookingTimelineProps) {
	if (history.length === 0) {
		return <>{emptyState}</>;
	}

	return (
		<ol className='flex flex-col gap-2'>
			{history.map((entry, index) => {
				const reason = getReason ? getReason(entry, index) : entry.reason;
				return (
					<li
						key={`${entry.fromStatus ?? 'start'}-${entry.toStatus}-${entry.occurredAt}`}
						className='relative flex flex-col gap-0.5 pl-4'
					>
						<span
							aria-hidden
							className='bg-muted-foreground/50 absolute top-[7px] left-0 size-1.5 rounded-full'
						/>
						<div className='flex flex-wrap items-baseline gap-x-2'>
							<span className='text-sm font-medium'>
								{labels?.[entry.toStatus] ?? BOOKING_STATUS_LABELS[entry.toStatus]}
							</span>
							<span className='text-muted-foreground text-xs'>
								{formatDateTime(entry.occurredAt)} · {renderActor(entry.actor)}
							</span>
						</div>
						{reason && <p className='text-muted-foreground text-sm'>{reason}</p>}
					</li>
				);
			})}
		</ol>
	);
}

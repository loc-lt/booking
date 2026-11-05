import type { Booking } from '@booking-core/api-client';

const CANCELLABLE_STATUSES = new Set(['awaiting_payment', 'pending_approval', 'confirmed']);

/** Whether a booking can still be cancelled right now: an active, not-yet-started status, and before its cancellation cutoff (docs/domain/booking.md). */
export function isCancelOpen(booking: Booking, now: Date): boolean {
	if (!CANCELLABLE_STATUSES.has(booking.status)) {
		return false;
	}

	const start = new Date(booking.start).getTime();
	const cutoff = start - booking.appliedConfig.cancellation.allowedUntilMinutesBefore * 60_000;
	return now.getTime() < cutoff;
}

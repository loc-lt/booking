import type { Booking } from '@booking-core/api-client';

/** Whether a booking can be checked in right now: confirmed, and within its check-in window. */
export function isCheckInOpen(booking: Booking, now: Date): boolean {
	if (booking.status !== 'confirmed') {
		return false;
	}

	const { opensMinutesBefore, noShowAfterMinutes } = booking.appliedConfig.checkIn;
	const start = new Date(booking.start).getTime();
	const opensAt = start - opensMinutesBefore * 60_000;
	const closesAt = start + noShowAfterMinutes * 60_000;
	const nowMillis = now.getTime();

	return nowMillis >= opensAt && nowMillis < closesAt;
}

/**
 * Whether check-in is possible for this booking at all, regardless of who's
 * doing it: the resource type uses check-in (`checkIn.required`) and the
 * booking is within its window (`isCheckInOpen`). Shared by the member app's
 * `canSelfCheckIn` (which additionally gates on `selfCheckInAllowed`) and the
 * console's `canCheckInFromConsole` (which doesn't — an operator can always
 * check a booking in manually once this is true).
 */
export function isCheckInEligible(booking: Booking, now: Date): boolean {
	return booking.appliedConfig.checkIn.required && isCheckInOpen(booking, now);
}

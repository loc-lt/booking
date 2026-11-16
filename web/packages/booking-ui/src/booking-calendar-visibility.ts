import type { Booking } from '@booking-core/api-client';

const CONSOLE_HIDDEN_STATUSES: ReadonlySet<Booking['status']> = new Set([
	'cancelled',
	'rejected',
	'expired',
]);

const MEMBER_VISIBLE_STATUSES: ReadonlySet<Booking['status']> = new Set([
	'awaiting_payment',
	'pending_approval',
	'confirmed',
	'checked_in',
]);

/** Operators see every lifecycle outcome except records that never held or released the slot. */
export function isConsoleCalendarBooking(booking: Booking): boolean {
	return !CONSOLE_HIDDEN_STATUSES.has(booking.status);
}

/** Members see only bookings that are upcoming or currently in progress. */
export function isMemberCalendarBooking(booking: Booking): boolean {
	return MEMBER_VISIBLE_STATUSES.has(booking.status);
}

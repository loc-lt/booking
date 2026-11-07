import type { Booking } from '@booking-core/api-client';

/** A member may only cancel their own bookings, never one belonging to someone else. */
export function isOwnBooking(booking: Booking, currentMemberId: string): boolean {
	return booking.memberId === currentMemberId;
}

import type { Booking } from '@booking-core/api-client';
import { isCheckInOpen } from '@booking-core/booking-ui';

/**
 * Whether a member can check themselves in: the resource type uses check-in
 * at all (`checkIn.required`), self-check-in isn't turned off for it
 * (`checkIn.selfCheckInAllowed`, defaults to `true` — a meeting room might
 * require check-in but leave it to the front desk), and the booking is
 * within its check-in window (`isCheckInOpen`, which also covers status
 * being `confirmed`).
 */
export function canSelfCheckIn(booking: Booking, now: Date): boolean {
	const { required, selfCheckInAllowed = true } = booking.appliedConfig.checkIn;
	return required && selfCheckInAllowed && isCheckInOpen(booking, now);
}

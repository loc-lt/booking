import type { Booking } from '@booking-core/api-client';
import { isCheckInEligible } from '@booking-core/booking-ui';

/**
 * Whether a member can check themselves in: check-in applies to this booking
 * at all (`isCheckInEligible`, shared with the console's
 * `canCheckInFromConsole`), and self-check-in isn't turned off for it
 * (`checkIn.selfCheckInAllowed`, defaults to `true` — a meeting room might
 * require check-in but leave it to the front desk).
 */
export function canSelfCheckIn(booking: Booking, now: Date): boolean {
	const { selfCheckInAllowed = true } = booking.appliedConfig.checkIn;
	return selfCheckInAllowed && isCheckInEligible(booking, now);
}

import type { Booking } from '@booking-core/api-client';
import { isCheckInOpen } from '@booking-core/booking-ui';

/**
 * Whether an operator can check in a booking from the console: the resource
 * type uses check-in at all (`checkIn.required`), and the booking is within
 * its check-in window (`isCheckInOpen`, which also covers status being
 * `confirmed`). Not gated by `selfCheckInAllowed` — that flag only controls
 * the member's own check-in button; an operator can always check someone in
 * manually.
 */
export function canCheckInFromConsole(booking: Booking, now: Date): boolean {
	return booking.appliedConfig.checkIn.required && isCheckInOpen(booking, now);
}

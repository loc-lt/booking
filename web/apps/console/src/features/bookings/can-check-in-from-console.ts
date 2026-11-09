import type { Booking } from '@booking-core/api-client';
import { isCheckInEligible } from '@booking-core/booking-ui';

/**
 * Whether an operator can check in a booking from the console. Not gated by
 * `selfCheckInAllowed` — that flag only controls the member's own check-in
 * button; an operator can always check someone in manually once check-in
 * applies at all (`isCheckInEligible`, shared with the member app's
 * `canSelfCheckIn`).
 */
export function canCheckInFromConsole(booking: Booking, now: Date): boolean {
	return isCheckInEligible(booking, now);
}

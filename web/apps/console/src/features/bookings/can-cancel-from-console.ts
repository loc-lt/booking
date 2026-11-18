import type { BookingStatus } from '@booking-core/api-client';

/**
 * Whether an operator can cancel a booking from the console. Cancelling
 * while a booking is still pending approval is the member's call, not the
 * operator's — the operator approves, rejects, or leaves it for the member
 * to withdraw. Once a booking has moved past that stage (confirmed,
 * awaiting payment, etc.) the operator can cancel it as usual.
 */
export function canCancelFromConsole(status: BookingStatus): boolean {
	return status !== 'pending_approval';
}

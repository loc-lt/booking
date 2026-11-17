import type { Booking } from '@booking-core/api-client';
import { isCheckInOpen } from './check-in-window';

export interface BookingActionHandlers {
	onCheckIn?: () => void;
	onCancel?: () => void;
	onApprove?: () => void;
	onReject?: (reason: string) => void;
}

export function canApproveBooking(booking: Booking, onApprove?: () => void): boolean {
	return !!onApprove && booking.status === 'pending_approval';
}

export function canRejectBooking(booking: Booking, onReject?: (reason: string) => void): boolean {
	return !!onReject && booking.status === 'pending_approval';
}

export function canCheckInBooking(
	booking: Booking,
	onCheckIn: (() => void) | undefined,
	now: Date,
): boolean {
	return !!onCheckIn && isCheckInOpen(booking, now);
}

export function canCancelBooking(booking: Booking, onCancel?: () => void): boolean {
	return (
		!!onCancel &&
		(booking.status === 'awaiting_payment' ||
			booking.status === 'pending_approval' ||
			booking.status === 'confirmed')
	);
}

/**
 * Whether `BookingDetailsPanel` would render at least one action button for
 * this booking — so a caller wrapping it (e.g. in a footer with its own
 * divider) can skip that wrapper entirely when there's nothing to act on.
 */
export function hasAvailableBookingActions(
	booking: Booking,
	actions: BookingActionHandlers,
	now: Date = new Date(),
): boolean {
	return (
		canApproveBooking(booking, actions.onApprove) ||
		canRejectBooking(booking, actions.onReject) ||
		canCheckInBooking(booking, actions.onCheckIn, now) ||
		canCancelBooking(booking, actions.onCancel)
	);
}

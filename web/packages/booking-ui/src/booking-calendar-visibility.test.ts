import type { Booking } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { isConsoleCalendarBooking, isMemberCalendarBooking } from './booking-calendar-visibility';

function booking(status: Booking['status']): Booking {
	return { status } as Booking;
}

describe('calendar booking visibility', () => {
	it('shows every console status except cancelled, rejected, and expired', () => {
		for (const status of [
			'awaiting_payment',
			'pending_approval',
			'confirmed',
			'checked_in',
			'completed',
			'no_show',
		] as const) {
			expect(isConsoleCalendarBooking(booking(status)), status).toBe(true);
		}
		for (const status of ['cancelled', 'rejected', 'expired'] as const) {
			expect(isConsoleCalendarBooking(booking(status)), status).toBe(false);
		}
	});

	it('shows only upcoming and in-progress member statuses', () => {
		for (const status of [
			'awaiting_payment',
			'pending_approval',
			'confirmed',
			'checked_in',
		] as const) {
			expect(isMemberCalendarBooking(booking(status)), status).toBe(true);
		}
		for (const status of ['completed', 'no_show', 'cancelled', 'rejected', 'expired'] as const) {
			expect(isMemberCalendarBooking(booking(status)), status).toBe(false);
		}
	});
});

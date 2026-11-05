import type { Booking, BookingStatus } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { isCheckInOpen } from './check-in-window';

function booking(overrides: Partial<Booking> = {}): Booking {
	return {
		id: 'booking-1',
		resourceId: 'resource-1',
		resourceTypeId: 'type-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-12-15T10:00:00+07:00',
		end: '2026-12-15T10:30:00+07:00',
		status: 'confirmed',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'instant',
			checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
			cancellation: { allowedUntilMinutesBefore: 60 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00+07:00',
		updatedAt: '2026-12-15T08:00:00+07:00',
		...overrides,
	};
}

describe('isCheckInOpen', () => {
	it('is closed before the window opens', () => {
		const now = new Date('2026-12-15T09:44:00+07:00'); // 16 min before start, opens 15 min before
		expect(isCheckInOpen(booking(), now)).toBe(false);
	});

	it('is open exactly at the opening instant (inclusive)', () => {
		const now = new Date('2026-12-15T09:45:00+07:00'); // exactly 15 min before start
		expect(isCheckInOpen(booking(), now)).toBe(true);
	});

	it('is open inside the window, including after the start time', () => {
		expect(isCheckInOpen(booking(), new Date('2026-12-15T10:00:00+07:00'))).toBe(true);
		expect(isCheckInOpen(booking(), new Date('2026-12-15T10:10:00+07:00'))).toBe(true);
	});

	it('is closed exactly at the no-show cutoff (exclusive)', () => {
		const now = new Date('2026-12-15T10:15:00+07:00'); // exactly 15 min after start
		expect(isCheckInOpen(booking(), now)).toBe(false);
	});

	it('is closed well after the no-show cutoff', () => {
		expect(isCheckInOpen(booking(), new Date('2026-12-15T11:00:00+07:00'))).toBe(false);
	});

	it.each([
		'pending_approval',
		'checked_in',
		'cancelled',
		'no_show',
		'completed',
	] as BookingStatus[])('is closed for a %s booking regardless of timing', (status) => {
		const now = new Date('2026-12-15T10:00:00+07:00'); // inside what would otherwise be the window
		expect(isCheckInOpen(booking({ status }), now)).toBe(false);
	});
});

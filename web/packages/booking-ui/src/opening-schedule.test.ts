import type { AvailabilityException } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { fullDayUnavailableLabel, unavailableWindowsForDate } from './blackout';
import { isBlockingBooking } from './booking-occupancy';
import { getDragBounds, getMoveBounds, getMoveMaxEnd } from './booking-time-grid';

const DATE = '2026-12-20';
const OPEN: AvailabilityException = {
	id: 'open',
	kind: 'open',
	resourceId: 'resource-1',
	start: `${DATE}T10:00:00+07:00`,
	end: `${DATE}T12:00:00+07:00`,
	createdAt: `${DATE}T00:00:00+07:00`,
};
const BLOCK: AvailabilityException = {
	...OPEN,
	id: 'block',
	kind: 'block',
	start: `${DATE}T11:00:00+07:00`,
	end: `${DATE}T11:30:00+07:00`,
	note: 'Maintenance',
};

describe('calendar opening schedule', () => {
	it('distinguishes an omitted schedule from explicitly closed weekly hours', () => {
		expect(unavailableWindowsForDate(DATE, [])).toEqual([]);
		expect(unavailableWindowsForDate(DATE, [], [])).toEqual([
			{ startMinutes: 0, endMinutes: 1440, label: 'Closed' },
		]);
	});

	it('closes before, between, and after weekly ranges', () => {
		expect(
			unavailableWindowsForDate(
				DATE,
				[],
				[
					{ weekday: 6, opens: '09:00', closes: '12:00' },
					{ weekday: 6, opens: '13:00', closes: '17:00' },
				],
			),
		).toEqual([
			{ startMinutes: 0, endMinutes: 540, label: 'Closed' },
			{ startMinutes: 720, endMinutes: 780, label: 'Closed' },
			{ startMinutes: 1020, endMinutes: 1440, label: 'Closed' },
		]);
	});

	it('keeps blackouts inside extra openings and restores closure when the opening is removed', () => {
		const windows = unavailableWindowsForDate(DATE, [OPEN, BLOCK], []);
		expect(windows).toEqual([
			{ startMinutes: 0, endMinutes: 600, label: 'Closed' },
			{ startMinutes: 720, endMinutes: 1440, label: 'Closed' },
			{ startMinutes: 660, endMinutes: 690, label: 'Maintenance', exception: BLOCK },
		]);
		expect(fullDayUnavailableLabel(windows)).toBeUndefined();
		expect(fullDayUnavailableLabel(unavailableWindowsForDate(DATE, [BLOCK], []))).toBe('Closed');
	});

	it('keeps a full-day blackout closed even with an extra opening', () => {
		const fullDay = { ...BLOCK, start: `${DATE}T00:00:00+07:00`, end: '2026-12-21T00:00:00+07:00' };
		expect(fullDayUnavailableLabel(unavailableWindowsForDate(DATE, [OPEN, fullDay], []))).toBe(
			'Maintenance',
		);
	});

	it('bounds dragging, resizing, and moving to the open interval before a blackout', () => {
		const windows = unavailableWindowsForDate(DATE, [OPEN, BLOCK], []);
		expect(getDragBounds([], 630, isBlockingBooking, 0, windows)).toEqual({
			lower: 600,
			upper: 660,
		});
		expect(getMoveBounds([], 630, 30, isBlockingBooking, 0, windows)).toEqual({
			lower: 600,
			upper: 630,
		});
		expect(getMoveMaxEnd([], 630, isBlockingBooking, 0, windows)).toBe(660);
		expect(getDragBounds([], 540, isBlockingBooking, 0, windows)).toEqual({
			lower: 540,
			upper: 540,
		});
	});
});

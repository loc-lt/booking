import { describe, expect, it } from 'vitest';
import type { AvailabilityException, OpeningHoursRange } from './generated/models';
import { openingWindowsForDate } from './opening-windows';

const SUNDAY = '2026-12-20';
const WEEKLY: OpeningHoursRange[] = [
	{ weekday: 6, opens: '09:00', closes: '12:00' },
	{ weekday: 6, opens: '13:00', closes: '17:00' },
];
const OPEN: AvailabilityException = {
	id: 'extra-opening',
	kind: 'open',
	resourceId: 'resource-1',
	start: `${SUNDAY}T11:00:00+07:00`,
	end: `${SUNDAY}T12:30:00+07:00`,
	createdAt: '2026-11-01T00:00:00+07:00',
};

describe('openingWindowsForDate', () => {
	it('uses Monday-based weekdays and leaves missing weekdays closed', () => {
		expect(openingWindowsForDate(SUNDAY, WEEKLY, [])).toEqual([
			{ startMinutes: 540, endMinutes: 720 },
			{ startMinutes: 780, endMinutes: 1020 },
		]);
		expect(openingWindowsForDate('2026-12-21', WEEKLY, [])).toEqual([]);
	});

	it('merges overlapping and adjacent openings without filling a remaining gap', () => {
		const adjacent = {
			...OPEN,
			id: 'adjacent',
			start: `${SUNDAY}T12:30:00+07:00`,
			end: `${SUNDAY}T12:45:00+07:00`,
		};
		expect(openingWindowsForDate(SUNDAY, WEEKLY, [adjacent, OPEN, OPEN])).toEqual([
			{ startMinutes: 540, endMinutes: 765 },
			{ startMinutes: 780, endMinutes: 1020 },
		]);
	});

	it('opens an otherwise closed day only for the extra opening interval', () => {
		expect(openingWindowsForDate(SUNDAY, [], [])).toEqual([]);
		expect(openingWindowsForDate(SUNDAY, [], [OPEN])).toEqual([
			{ startMinutes: 660, endMinutes: 750 },
		]);
	});

	it('clips multi-day openings and excludes an end exactly at midnight', () => {
		const overnight = {
			...OPEN,
			start: `${SUNDAY}T22:00:00+07:00`,
			end: '2026-12-22T00:00:00+07:00',
		};
		expect(openingWindowsForDate(SUNDAY, [], [overnight])).toEqual([
			{ startMinutes: 1320, endMinutes: 1440 },
		]);
		expect(openingWindowsForDate('2026-12-21', [], [overnight])).toEqual([
			{ startMinutes: 0, endMinutes: 1440 },
		]);
		expect(openingWindowsForDate('2026-12-22', [], [overnight])).toEqual([]);
	});

	it('converts UTC exception timestamps to the site date before clipping', () => {
		const utc = { ...OPEN, start: '2026-12-19T23:00:00Z', end: '2026-12-20T02:00:00Z' };
		expect(openingWindowsForDate(SUNDAY, [], [utc], 'Asia/Ho_Chi_Minh')).toEqual([
			{ startMinutes: 360, endMinutes: 540 },
		]);
		expect(openingWindowsForDate('2026-12-19', [], [utc], 'Asia/Ho_Chi_Minh')).toEqual([]);
	});
});

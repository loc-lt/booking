import type { BlackoutDate } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { blackoutLabelForDate, isDateDisabled } from './blackout';

const CHRISTMAS: BlackoutDate = {
	label: 'Christmas Day',
	startDate: '2026-12-25',
	endDate: '2026-12-25',
};

const MAINTENANCE_WEEK: BlackoutDate = {
	label: 'Planned maintenance',
	startDate: '2026-06-01',
	endDate: '2026-06-07',
};

describe('blackoutLabelForDate', () => {
	it('returns undefined when there are no blackout ranges', () => {
		expect(blackoutLabelForDate('2026-12-25', [])).toBeUndefined();
	});

	it('returns the label for a date inside a single-day range', () => {
		expect(blackoutLabelForDate('2026-12-25', [CHRISTMAS])).toBe('Christmas Day');
	});

	it('returns undefined just outside a single-day range', () => {
		expect(blackoutLabelForDate('2026-12-24', [CHRISTMAS])).toBeUndefined();
		expect(blackoutLabelForDate('2026-12-26', [CHRISTMAS])).toBeUndefined();
	});

	it('treats a multi-day range as inclusive on both ends', () => {
		expect(blackoutLabelForDate('2026-06-01', [MAINTENANCE_WEEK])).toBe('Planned maintenance');
		expect(blackoutLabelForDate('2026-06-04', [MAINTENANCE_WEEK])).toBe('Planned maintenance');
		expect(blackoutLabelForDate('2026-06-07', [MAINTENANCE_WEEK])).toBe('Planned maintenance');
		expect(blackoutLabelForDate('2026-06-08', [MAINTENANCE_WEEK])).toBeUndefined();
	});

	it('checks every range, not just the first', () => {
		const ranges = [MAINTENANCE_WEEK, CHRISTMAS];
		expect(blackoutLabelForDate('2026-12-25', ranges)).toBe('Christmas Day');
	});
});

describe('isDateDisabled', () => {
	const today = '2026-11-04';

	it('is true for any date before today', () => {
		expect(isDateDisabled('2026-11-03', today, [])).toBe(true);
		expect(isDateDisabled('2025-01-01', today, [])).toBe(true);
	});

	it('is false for today itself and any future date, with no blackouts', () => {
		expect(isDateDisabled('2026-11-04', today, [])).toBe(false);
		expect(isDateDisabled('2026-11-05', today, [])).toBe(false);
	});

	it('is true for a future date inside a blackout range', () => {
		expect(isDateDisabled('2026-12-25', today, [CHRISTMAS])).toBe(true);
	});

	it('is false for a future date outside every blackout range', () => {
		expect(isDateDisabled('2026-12-24', today, [CHRISTMAS])).toBe(false);
	});

	it('a past blackout date is still disabled (the past-date check alone already covers it)', () => {
		const pastBlackout: BlackoutDate = {
			label: 'Old',
			startDate: '2026-01-01',
			endDate: '2026-01-02',
		};
		expect(isDateDisabled('2026-01-01', today, [pastBlackout])).toBe(true);
	});
});

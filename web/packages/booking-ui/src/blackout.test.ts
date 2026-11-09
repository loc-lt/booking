import type { AvailabilityException } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { blackoutLabelForDate, isDateDisabled } from './blackout';

const CHRISTMAS: AvailabilityException = {
	id: 'exc-1',
	resourceId: 'resource-1',
	kind: 'block',
	start: '2026-12-25T00:00:00+07:00',
	end: '2026-12-25T23:59:59+07:00',
	note: 'Christmas Day',
	createdAt: '2026-10-30T09:00:00+07:00',
};

const MAINTENANCE_WEEK: AvailabilityException = {
	id: 'exc-2',
	siteId: 'site-1',
	kind: 'block',
	start: '2026-06-01T00:00:00+07:00',
	end: '2026-06-07T23:59:59+07:00',
	note: 'Planned maintenance',
	createdAt: '2026-10-30T09:00:00+07:00',
};

const EXTRA_OPENING: AvailabilityException = {
	id: 'exc-3',
	resourceId: 'resource-1',
	kind: 'open',
	start: '2026-12-26T00:00:00+07:00',
	end: '2026-12-26T23:59:59+07:00',
	createdAt: '2026-10-30T09:00:00+07:00',
};

describe('blackoutLabelForDate', () => {
	it('returns undefined when there are no exceptions', () => {
		expect(blackoutLabelForDate('2026-12-25', [])).toBeUndefined();
	});

	it("returns the block exception's note for a date inside a single-day range", () => {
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

	it('checks every exception, not just the first', () => {
		const exceptions = [MAINTENANCE_WEEK, CHRISTMAS];
		expect(blackoutLabelForDate('2026-12-25', exceptions)).toBe('Christmas Day');
	});

	it('falls back to reasonCode, then a generic string, when note is unset', () => {
		const coded: AvailabilityException = {
			...CHRISTMAS,
			note: undefined,
			reasonCode: 'public_holiday',
		};
		expect(blackoutLabelForDate('2026-12-25', [coded])).toBe('public_holiday');

		const bare: AvailabilityException = { ...CHRISTMAS, note: undefined, reasonCode: undefined };
		expect(blackoutLabelForDate('2026-12-25', [bare])).toBe('Closed');
	});

	it('an "open" exception never closes a date — only "block" does', () => {
		expect(blackoutLabelForDate('2026-12-26', [EXTRA_OPENING])).toBeUndefined();
	});
});

describe('isDateDisabled', () => {
	const today = '2026-11-04';

	it('is true for any date before today', () => {
		expect(isDateDisabled('2026-11-03', today, [])).toBe(true);
		expect(isDateDisabled('2025-01-01', today, [])).toBe(true);
	});

	it('is false for today itself and any future date, with no exceptions', () => {
		expect(isDateDisabled('2026-11-04', today, [])).toBe(false);
		expect(isDateDisabled('2026-11-05', today, [])).toBe(false);
	});

	it('is true for a future date inside a block exception', () => {
		expect(isDateDisabled('2026-12-25', today, [CHRISTMAS])).toBe(true);
	});

	it('is false for a future date outside every block exception', () => {
		expect(isDateDisabled('2026-12-24', today, [CHRISTMAS])).toBe(false);
	});

	it('a past block exception is still disabled (the past-date check alone already covers it)', () => {
		const pastBlock: AvailabilityException = {
			...CHRISTMAS,
			start: '2026-01-01T00:00:00+07:00',
			end: '2026-01-02T23:59:59+07:00',
		};
		expect(isDateDisabled('2026-01-01', today, [pastBlock])).toBe(true);
	});
});

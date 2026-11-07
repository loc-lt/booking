import { describe, expect, it } from 'vitest';
import {
	buildCalendarDate,
	formatCalendarDate,
	padNumber,
	parseCalendarDateTime,
} from './calendar-picker-utils';

describe('padNumber', () => {
	it('pads single digits to two characters', () => {
		expect(padNumber(5)).toBe('05');
	});

	it('leaves two-digit numbers unchanged', () => {
		expect(padNumber(15)).toBe('15');
	});
});

describe('formatCalendarDate', () => {
	it('formats a date as YYYY-MM-DD using local fields', () => {
		expect(formatCalendarDate(new Date(2026, 1, 5))).toBe('2026-02-05');
	});
});

describe('buildCalendarDate', () => {
	it('builds a valid date from year/month/day', () => {
		const date = buildCalendarDate(2026, 12, 15);
		expect(date && formatCalendarDate(date)).toBe('2026-12-15');
	});

	it('rejects a day that does not exist in that month, instead of rolling over', () => {
		expect(buildCalendarDate(2026, 2, 30)).toBeUndefined(); // Feb never has 30 days
		expect(buildCalendarDate(2026, 4, 31)).toBeUndefined(); // April has 30 days
	});

	it('accepts Feb 29 only in a leap year', () => {
		expect(buildCalendarDate(2028, 2, 29)).toBeDefined(); // 2028 is a leap year
		expect(buildCalendarDate(2026, 2, 29)).toBeUndefined(); // 2026 is not
	});
});

describe('parseCalendarDateTime', () => {
	it('parses a date-only value, defaulting the time to midnight', () => {
		const date = parseCalendarDateTime('2026-12-15');
		expect(date?.getHours()).toBe(0);
		expect(date?.getMinutes()).toBe(0);
		expect(date?.getSeconds()).toBe(0);
		expect(date && formatCalendarDate(date)).toBe('2026-12-15');
	});

	it('parses a date with hours and minutes', () => {
		const date = parseCalendarDateTime('2026-12-15 09:30');
		expect(date?.getHours()).toBe(9);
		expect(date?.getMinutes()).toBe(30);
		expect(date?.getSeconds()).toBe(0);
	});

	it('parses a date with hours, minutes and seconds', () => {
		const date = parseCalendarDateTime('2026-12-15 09:30:45');
		expect(date?.getSeconds()).toBe(45);
	});

	it('trims surrounding whitespace', () => {
		expect(parseCalendarDateTime('  2026-12-15  ')).toBeDefined();
	});

	it('returns undefined for an unrecognised format', () => {
		expect(parseCalendarDateTime('15/12/2026')).toBeUndefined();
		expect(parseCalendarDateTime('not a date')).toBeUndefined();
	});

	it('returns undefined when the date part does not round-trip (e.g. Feb 30)', () => {
		expect(parseCalendarDateTime('2026-02-30')).toBeUndefined();
	});
});

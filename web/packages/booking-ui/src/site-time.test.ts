import { describe, expect, it } from 'vitest';
import {
	combineDateAndMinutesAtOffset,
	combineDateAndTimeAtOffset,
	siteDateKey,
	siteMinutesFromMidnight,
	siteNow,
	siteTimeKey,
} from './site-time';

describe('siteDateKey', () => {
	it('reads the literal date digits regardless of offset', () => {
		expect(siteDateKey('2026-12-15T09:00:00+07:00')).toBe('2026-12-15');
		expect(siteDateKey('2026-12-15T09:00:00Z')).toBe('2026-12-15');
	});
});

describe('siteTimeKey', () => {
	it('reads the literal time digits as HH:MM', () => {
		expect(siteTimeKey('2026-12-15T09:05:00+07:00')).toBe('09:05');
	});
});

describe('siteMinutesFromMidnight', () => {
	it('reads the literal hour/minute digits, ignoring the offset', () => {
		expect(siteMinutesFromMidnight('2026-12-15T09:30:00+07:00')).toBe(570);
		expect(siteMinutesFromMidnight('2026-12-15T00:00:00Z')).toBe(0);
	});
});

describe('combineDateAndMinutesAtOffset', () => {
	it('builds a timestamp from a date key and minutes, with the given offset', () => {
		expect(combineDateAndMinutesAtOffset('2026-12-15', 570, '+07:00')).toBe(
			'2026-12-15T09:30:00+07:00',
		);
	});

	it('defaults to +00:00 when no offset is given', () => {
		expect(combineDateAndMinutesAtOffset('2026-12-15', 0)).toBe('2026-12-15T00:00:00+00:00');
	});

	it('rolls over into the next day once minutes reaches a full day', () => {
		expect(combineDateAndMinutesAtOffset('2026-12-15', 24 * 60, '+07:00')).toBe(
			'2026-12-16T00:00:00+07:00',
		);
	});
});

describe('combineDateAndTimeAtOffset', () => {
	it('builds a timestamp from a date key and HH:MM time, with the given offset', () => {
		expect(combineDateAndTimeAtOffset('2026-12-15', '09:30', '+07:00')).toBe(
			'2026-12-15T09:30:00+07:00',
		);
	});
});

describe('siteNow', () => {
	it("shifts the real current instant by the given offset, not the test machine's own timezone", () => {
		const utcNow = siteNow('+00:00');
		const plusSeven = siteNow('+07:00');
		const minutesDiff = (plusSeven.minutes - utcNow.minutes + 24 * 60) % (24 * 60);
		expect(minutesDiff).toBe(7 * 60);
	});
});

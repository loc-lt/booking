import { describe, expect, it } from 'vitest';
import { buildMonthDays } from './booking-month-grid';

describe('buildMonthDays', () => {
	it('pads November 2026 out to full Monday-start weeks', () => {
		// Nov 1 2026 is a Sunday, Nov 30 2026 is a Monday — six full weeks.
		const days = buildMonthDays('2026-11-15');
		expect(days[0]).toBe('2026-10-26');
		expect(days[days.length - 1]).toBe('2026-12-06');
		expect(days).toHaveLength(42);
	});

	it('always returns a whole number of 7-day weeks', () => {
		expect(buildMonthDays('2026-02-10').length % 7).toBe(0);
		expect(buildMonthDays('2027-01-01').length % 7).toBe(0);
	});

	it('includes every day of the reference month', () => {
		const days = buildMonthDays('2026-02-15');
		for (let day = 1; day <= 28; day++) {
			expect(days).toContain(`2026-02-${String(day).padStart(2, '0')}`);
		}
	});
});

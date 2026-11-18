import { describe, expect, it } from 'vitest';
import { buildTimeOptions } from './booking-create-panel';

describe('buildTimeOptions', () => {
	it('builds 96 quarter-hour options for a 15-minute step, starting at 00:00', () => {
		const options = buildTimeOptions(15);
		expect(options).toHaveLength(96);
		expect(options[0]).toBe('00:00');
		expect(options[1]).toBe('00:15');
		expect(options.at(-1)).toBe('23:45');
	});

	it('builds 24 hourly options for a 60-minute step, matching an hourly-slot resource type', () => {
		const options = buildTimeOptions(60);
		expect(options).toHaveLength(24);
		expect(options[0]).toBe('00:00');
		expect(options[9]).toBe('09:00');
		expect(options.at(-1)).toBe('23:00');
	});

	it('pads single-digit hours and minutes', () => {
		const options = buildTimeOptions(30);
		expect(options).toContain('05:30');
		expect(options).toContain('09:00');
	});

	it('floors a step that does not evenly divide a day, rather than overshooting past midnight', () => {
		const options = buildTimeOptions(7);
		// 1440 / 7 = 205.71…, so the 206th slot (23:52) would cross midnight —
		// floored to 205 options, the last one safely inside the day.
		expect(options).toHaveLength(205);
		expect(options.at(-1)).toBe('23:48');
	});
});

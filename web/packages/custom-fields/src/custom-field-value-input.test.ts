import { describe, expect, it } from 'vitest';
import { dateTimePickerValueToIso, isoToDateTimePickerValue } from './custom-field-value-input';

describe('isoToDateTimePickerValue / dateTimePickerValueToIso', () => {
	it('round-trips an ISO datetime through the picker format', () => {
		const original = new Date(2026, 0, 15, 9, 30, 0);
		const iso = original.toISOString();

		const pickerValue = isoToDateTimePickerValue(iso);
		expect(dateTimePickerValueToIso(pickerValue)).toBe(iso);
	});

	it('returns an empty string for an unparsable date', () => {
		expect(isoToDateTimePickerValue('not-a-date')).toBe('');
	});
});

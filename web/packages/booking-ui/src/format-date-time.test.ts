import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatTime, formatTimeRange } from './format-date-time';

// No 'Z' suffix: these are local-time ISO strings, so the asserted output
// doesn't depend on the test runner's timezone.

describe('formatDate', () => {
	it('formats date only, no time', () => {
		expect(formatDate('2026-12-15T14:00:00')).toMatch(/Tue, Dec 15, 2026/);
	});
});

describe('formatTime', () => {
	it('formats time only', () => {
		expect(formatTime('2026-12-15T14:00:00')).toMatch(/2:00\s*PM/);
	});
});

describe('formatDateTime', () => {
	it('formats date and time', () => {
		expect(formatDateTime('2026-12-15T14:00:00')).toMatch(/Dec 15, 2:00\s*PM/);
	});
});

describe('formatTimeRange', () => {
	it('collapses the end to time-only when both fall on the same day', () => {
		expect(formatTimeRange('2026-12-15T14:00:00', '2026-12-15T15:30:00')).toMatch(
			/^Dec 15, 2:00\s*PM – 3:30\s*PM$/,
		);
	});

	it('shows the full date and time for both ends when they fall on different days', () => {
		const range = formatTimeRange('2026-12-15T23:00:00', '2026-12-16T01:00:00');
		expect(range).toMatch(/Dec 15/);
		expect(range).toMatch(/Dec 16/);
	});
});

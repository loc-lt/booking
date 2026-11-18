import { BookingStatus } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { canCancelFromConsole } from './can-cancel-from-console';

describe('canCancelFromConsole', () => {
	it('is false while a booking is pending approval — only the member can withdraw it at that stage', () => {
		expect(canCancelFromConsole(BookingStatus.pending_approval)).toBe(false);
	});

	it.each(
		Object.values(BookingStatus).filter((status) => status !== BookingStatus.pending_approval),
	)('is true for every other status (%s)', (status) => {
		expect(canCancelFromConsole(status)).toBe(true);
	});
});

import type { AvailabilitySlot } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import { defaultIsSlotDisabled, isSameSlot } from './availability-grid';

function slot(overrides: Partial<AvailabilitySlot> = {}): AvailabilitySlot {
	return {
		start: '2026-12-15T09:00:00',
		end: '2026-12-15T09:30:00',
		resourceIds: ['r1'],
		...overrides,
	};
}

describe('defaultIsSlotDisabled', () => {
	it('is disabled when no resources are free', () => {
		expect(defaultIsSlotDisabled(slot({ resourceIds: [] }))).toBe(true);
	});

	it('is enabled when at least one resource is free', () => {
		expect(defaultIsSlotDisabled(slot({ resourceIds: ['r1'] }))).toBe(false);
	});
});

describe('isSameSlot', () => {
	it('is true for slots with matching start and end, even as distinct objects', () => {
		expect(isSameSlot(slot(), slot())).toBe(true);
	});

	it('is false when either start or end differs', () => {
		expect(isSameSlot(slot(), slot({ start: '2026-12-15T10:00:00' }))).toBe(false);
		expect(isSameSlot(slot(), slot({ end: '2026-12-15T10:00:00' }))).toBe(false);
	});
});

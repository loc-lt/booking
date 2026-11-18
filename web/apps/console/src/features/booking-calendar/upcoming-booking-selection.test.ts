import type { Resource, ResourceType, UpcomingBookingSummary } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import {
	buildUpcomingBookingBadges,
	closestUpcomingBookingSelection,
} from './upcoming-booking-selection';

const TYPES = [{ id: 'rooms' }, { id: 'courts' }] as ResourceType[];
const RESOURCES = [
	{ id: 'room-a', resourceTypeId: 'rooms' },
	{ id: 'room-b', resourceTypeId: 'rooms' },
	{ id: 'court-a', resourceTypeId: 'courts' },
] as Resource[];
const SUMMARY: UpcomingBookingSummary = {
	resources: [
		{
			nextBookingStart: '2026-11-16T10:00:00+07:00',
			resourceId: 'room-a',
			upcomingBookingCount: 2,
		},
		{
			nextBookingStart: '2026-11-15T10:00:00+07:00',
			resourceId: 'court-a',
			upcomingBookingCount: 3,
		},
	],
};

describe('upcoming booking sidebar data', () => {
	it('shows resource counts, zeroes, and type totals', () => {
		const badges = buildUpcomingBookingBadges(TYPES, RESOURCES, SUMMARY);

		expect([...badges.resources]).toEqual([
			['room-a', 2],
			['room-b', 0],
			['court-a', 3],
		]);
		expect([...badges.resourceTypes]).toEqual([
			['rooms', 2],
			['courts', 3],
		]);
	});

	it('selects the resource and date of the closest upcoming booking', () => {
		expect(closestUpcomingBookingSelection(RESOURCES, SUMMARY)).toEqual({
			bookingStart: '2026-11-15T10:00:00+07:00',
			referenceDate: '2026-11-15',
			resourceId: 'court-a',
		});
	});

	it('leaves selection empty when there are no upcoming bookings', () => {
		expect(closestUpcomingBookingSelection(RESOURCES, { resources: [] })).toBeUndefined();
	});
});

import type { Booking, ResourceType } from '@booking-core/api-client';
import { describe, expect, it } from 'vitest';
import {
	groupBookingsByResourceType,
	groupBookingsBySite,
	resolveSelectedBooking,
} from './group-pending-bookings';

function makeBooking(
	overrides: Partial<Booking> & Pick<Booking, 'id' | 'resourceTypeId'>,
): Booking {
	return {
		resourceId: 'resource-1',
		siteId: 'site-1',
		memberId: 'member-1',
		start: '2026-12-15T09:00:00Z',
		end: '2026-12-15T09:30:00Z',
		status: 'pending_approval',
		customFieldValues: {},
		appliedConfig: {
			flowConfigVersion: 1,
			ruleSetVersion: 1,
			confirmation: 'approval',
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
			cancellation: { allowedUntilMinutesBefore: 0 },
		},
		history: [],
		createdAt: '2026-12-15T08:00:00Z',
		updatedAt: '2026-12-15T08:00:00Z',
		...overrides,
	};
}

function makeResourceType(id: string, label: string): ResourceType {
	return {
		id,
		key: id,
		label,
		version: 1,
		fields: [],
		flowConfig: {
			confirmation: 'approval',
			checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
			cancellation: { allowedUntilMinutesBefore: 0 },
		},
		availabilityConfig: { slotMinutes: 30 },
		createdAt: '2026-10-28T09:00:00Z',
		updatedAt: '2026-10-28T09:00:00Z',
	};
}

describe('groupBookingsByResourceType', () => {
	it('groups bookings under their resource type', () => {
		const phoneBooth = makeBooking({ id: 'b1', resourceTypeId: 'type-phone' });
		const conferenceRoom = makeBooking({ id: 'b2', resourceTypeId: 'type-conf' });
		const resourceTypesById = new Map([
			['type-phone', makeResourceType('type-phone', 'Phone booth')],
			['type-conf', makeResourceType('type-conf', 'Conference room')],
		]);

		const groups = groupBookingsByResourceType([phoneBooth, conferenceRoom], resourceTypesById);

		expect(groups).toHaveLength(2);
		expect(groups.find((g) => g.resourceTypeId === 'type-phone')?.bookings).toEqual([phoneBooth]);
		expect(groups.find((g) => g.resourceTypeId === 'type-conf')?.bookings).toEqual([
			conferenceRoom,
		]);
	});

	it('collects multiple bookings of the same resource type into one group', () => {
		const first = makeBooking({ id: 'b1', resourceTypeId: 'type-phone' });
		const second = makeBooking({ id: 'b2', resourceTypeId: 'type-phone' });
		const resourceTypesById = new Map([
			['type-phone', makeResourceType('type-phone', 'Phone booth')],
		]);

		const groups = groupBookingsByResourceType([first, second], resourceTypesById);

		expect(groups).toHaveLength(1);
		expect(groups.at(0)?.bookings).toEqual([first, second]);
	});

	it('falls back to "Other" when the booking references an unknown resource type', () => {
		const booking = makeBooking({ id: 'b1', resourceTypeId: 'type-unknown' });

		const groups = groupBookingsByResourceType([booking], new Map());

		expect(groups).toEqual([
			{ resourceTypeId: 'type-unknown', label: 'Other', bookings: [booking] },
		]);
	});

	it('sorts groups alphabetically by label', () => {
		const zebra = makeBooking({ id: 'b1', resourceTypeId: 'type-zebra' });
		const alpha = makeBooking({ id: 'b2', resourceTypeId: 'type-alpha' });
		const resourceTypesById = new Map([
			['type-zebra', makeResourceType('type-zebra', 'Zebra room')],
			['type-alpha', makeResourceType('type-alpha', 'Alpha room')],
		]);

		const groups = groupBookingsByResourceType([zebra, alpha], resourceTypesById);

		expect(groups.map((g) => g.label)).toEqual(['Alpha room', 'Zebra room']);
	});

	it('returns no groups for an empty booking list', () => {
		expect(groupBookingsByResourceType([], new Map())).toEqual([]);
	});
});

describe('groupBookingsBySite', () => {
	it('groups by site first, then by resource type, and sorts both levels by label', () => {
		const hanoiCourt = makeBooking({
			id: 'b1',
			siteId: 'site-hanoi',
			resourceTypeId: 'type-court',
		});
		const hanoiBooth = makeBooking({
			id: 'b2',
			siteId: 'site-hanoi',
			resourceTypeId: 'type-booth',
		});
		const saigonBooth = makeBooking({
			id: 'b3',
			siteId: 'site-saigon',
			resourceTypeId: 'type-booth',
		});
		const siteLabels = new Map([
			['site-saigon', 'Sài Gòn'],
			['site-hanoi', 'Hà Nội'],
		]);
		const resourceTypes = new Map([
			['type-court', makeResourceType('type-court', 'Sports court')],
			['type-booth', makeResourceType('type-booth', 'Phone booth')],
		]);

		const groups = groupBookingsBySite(
			[hanoiCourt, saigonBooth, hanoiBooth],
			siteLabels,
			resourceTypes,
		);

		expect(groups.map((group) => group.label)).toEqual(['Hà Nội', 'Sài Gòn']);
		expect(groups[0]?.resourceTypes.map((group) => group.label)).toEqual([
			'Phone booth',
			'Sports court',
		]);
		expect(groups[1]?.resourceTypes[0]?.bookings).toEqual([saigonBooth]);
	});

	it('keeps bookings visible when their site metadata is unavailable', () => {
		const booking = makeBooking({
			id: 'b1',
			siteId: 'site-unknown',
			resourceTypeId: 'type-unknown',
		});

		expect(groupBookingsBySite([booking], new Map(), new Map())).toEqual([
			{
				siteId: 'site-unknown',
				label: 'Other site',
				resourceTypes: [{ resourceTypeId: 'type-unknown', label: 'Other', bookings: [booking] }],
			},
		]);
	});
});

describe('resolveSelectedBooking', () => {
	const first = makeBooking({ id: 'b1', resourceTypeId: 'type-1' });
	const second = makeBooking({ id: 'b2', resourceTypeId: 'type-1' });

	it('returns the booking matching the selected id', () => {
		expect(resolveSelectedBooking([first, second], 'b2')).toBe(second);
	});

	it('falls back to the first booking when nothing is selected yet', () => {
		expect(resolveSelectedBooking([first, second], undefined)).toBe(first);
	});

	it('falls back to the first remaining booking once the selected one is gone (e.g. approved)', () => {
		// Simulates the list after `first` was approved and dropped out of the pending query.
		expect(resolveSelectedBooking([second], 'b1')).toBe(second);
	});

	it('returns undefined when there is nothing left to show', () => {
		expect(resolveSelectedBooking([], 'b1')).toBeUndefined();
	});
});

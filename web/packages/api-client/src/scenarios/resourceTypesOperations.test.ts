import { beforeEach, describe, expect, it } from 'vitest';
import type { OpeningHours, Resource, ResourceType, Site } from '../generated/models';
import { listAllBookings, resetBookingsState, searchAvailabilityOp } from './bookingsOperations';
import {
	COURT_1_ID,
	COURT_2_ID,
	closeSiteOp,
	createResourceOp,
	createResourceTypeOp,
	createSiteOp,
	DEMO_SITE_ID,
	deleteResourceHoursOp,
	findResource,
	findResourceType,
	getResourceHoursOp,
	getResourceOp,
	getResourceTypeOp,
	getSiteOp,
	HANOI_SITE_ID,
	listResourcesOp,
	listSitesOp,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	PHONE_BOOTH_1_ID,
	PHONE_BOOTH_TYPE_ID,
	reopenSiteOp,
	resetResourceTypesState,
	setResourceHoursOp,
	setSiteHoursOp,
	updateResourceTypeOp,
} from './resourceTypesOperations';

const UNKNOWN_ID = '00000000-0000-7000-8000-000000000000';

beforeEach(() => {
	resetBookingsState();
	resetResourceTypesState();
});

function createTestSite(code = 'test_site'): Site {
	const result = createSiteOp({
		code,
		name: 'Test site',
		timezone: 'Asia/Ho_Chi_Minh',
		address: { city: 'Da Nang', countryCode: 'VN' },
	});
	expect(result.status).toBe(201);
	return result.body as Site;
}

describe('getSiteOp', () => {
	it('returns the site when found', () => {
		const result = getSiteOp(DEMO_SITE_ID);
		expect(result.status).toBe(200);
		expect((result.body as { id: string }).id).toBe(DEMO_SITE_ID);
	});

	it('404s for an unknown site id', () => {
		const result = getSiteOp(UNKNOWN_ID);
		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});
});

describe('site seeds and resource filtering', () => {
	it('keeps resources tied to their seeded site', () => {
		const sites = listSitesOp().body.data;
		expect(sites.map((site) => site.id)).toEqual(
			expect.arrayContaining([DEMO_SITE_ID, HANOI_SITE_ID]),
		);

		const hanoiResources = listResourcesOp({ siteId: HANOI_SITE_ID }).body.data;
		expect(hanoiResources.map((resource) => resource.id)).toEqual([COURT_1_ID, COURT_2_ID]);
		expect(hanoiResources.every((resource) => resource.siteId === HANOI_SITE_ID)).toBe(true);
		expect(
			listResourcesOp({ siteId: DEMO_SITE_ID }).body.data.some(
				(resource) => resource.id === COURT_1_ID || resource.id === COURT_2_ID,
			),
		).toBe(false);
	});
});

describe('opening hours', () => {
	it('rejects overlapping ranges but permits adjacent ranges on the same day', () => {
		const overlapping = setSiteHoursOp(DEMO_SITE_ID, {
			weekly: [
				{ weekday: 0, opens: '09:00', closes: '12:00' },
				{ weekday: 0, opens: '11:30', closes: '14:00' },
			],
		});

		expect(overlapping.status).toBe(422);
		expect(overlapping.body).toMatchObject({
			code: 'VALIDATION_FAILED',
			errors: [{ field: 'weekly' }],
		});

		const adjacent = setSiteHoursOp(DEMO_SITE_ID, {
			weekly: [
				{ weekday: 0, opens: '13:00', closes: '17:00' },
				{ weekday: 0, opens: '09:00', closes: '13:00' },
			],
		});

		expect(adjacent.status).toBe(200);
		expect((adjacent.body as OpeningHours).weekly).toEqual([
			{ weekday: 0, opens: '09:00', closes: '13:00' },
			{ weekday: 0, opens: '13:00', closes: '17:00' },
		]);
	});

	it('inherits site hours, uses a resource override, then restores inheritance', () => {
		setSiteHoursOp(DEMO_SITE_ID, {
			weekly: [{ weekday: 0, opens: '09:00', closes: '17:00' }],
		});

		expect(getResourceHoursOp(PHONE_BOOTH_1_ID).body).toEqual({
			weekly: [{ weekday: 0, opens: '09:00', closes: '17:00' }],
			inherited: true,
		});

		setResourceHoursOp(PHONE_BOOTH_1_ID, {
			weekly: [{ weekday: 0, opens: '10:00', closes: '16:00' }],
		});
		expect(getResourceHoursOp(PHONE_BOOTH_1_ID).body).toEqual({
			weekly: [{ weekday: 0, opens: '10:00', closes: '16:00' }],
			inherited: false,
		});

		const restored = deleteResourceHoursOp(PHONE_BOOTH_1_ID);
		expect(restored.body).toEqual({
			weekly: [{ weekday: 0, opens: '09:00', closes: '17:00' }],
			inherited: true,
		});
	});
});

describe('site lifecycle', () => {
	it('does not close a site with upcoming or in-progress bookings', () => {
		const result = closeSiteOp(DEMO_SITE_ID, listAllBookings());

		expect(result.status).toBe(409);
		expect(result.body).toMatchObject({ code: 'INVALID_TRANSITION' });
		expect((getSiteOp(DEMO_SITE_ID).body as Site).status).toBe('active');
	});

	it('closes and reopens an empty site, disabling availability and new resources while closed', () => {
		const site = createTestSite();
		setSiteHoursOp(site.id, {
			weekly: [{ weekday: 0, opens: '09:00', closes: '10:00' }],
		});
		const resourceResult = createResourceOp({
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: site.id,
			label: 'Test booth',
		});
		expect(resourceResult.status).toBe(201);
		const resource = resourceResult.body as Resource;

		const closed = closeSiteOp(site.id, []);
		expect(closed.status).toBe(200);
		expect((closed.body as Site).status).toBe('closed');

		const availability = searchAvailabilityOp({
			siteId: site.id,
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			resourceId: resource.id,
			date: '2026-12-14',
		});
		expect(availability.body).toMatchObject({
			closedReason: 'This site is closed.',
			slots: [],
		});

		const newResource = createResourceOp({
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: site.id,
			label: 'Another booth',
		});
		expect(newResource.status).toBe(422);
		expect(newResource.body).toMatchObject({ code: 'VALIDATION_FAILED' });

		const reopened = reopenSiteOp(site.id);
		expect(reopened.status).toBe(200);
		expect((reopened.body as Site).status).toBe('active');
		expect(
			(
				searchAvailabilityOp({
					siteId: site.id,
					resourceTypeId: PHONE_BOOTH_TYPE_ID,
					resourceId: resource.id,
					date: '2026-12-14',
				}).body as { slots: unknown[] }
			).slots,
		).toHaveLength(4);
	});
});

describe('createResourceTypeOp', () => {
	it('creates a resource type with version 1 and a generated id', () => {
		const result = createResourceTypeOp({
			key: 'desk',
			label: 'Desk',
			fields: [],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
				cancellation: { allowedUntilMinutesBefore: 0 },
			},
			availabilityConfig: { slotMinutes: 30 },
		});

		expect(result.status).toBe(201);
		const created = result.body as ResourceType;
		expect(created.version).toBe(1);
		expect(created.key).toBe('desk');
		expect(created.label).toBe('Desk');
		expect(created.id).toBeTruthy();
		expect(created.id).not.toBe(UNKNOWN_ID);
	});
});

describe('updateResourceTypeOp', () => {
	it('bumps the version and applies the patch', () => {
		const result = updateResourceTypeOp(PHONE_BOOTH_TYPE_ID, {
			baseVersion: 1,
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
				cancellation: { allowedUntilMinutesBefore: 30 },
			},
			availabilityConfig: { slotMinutes: 15 },
		});

		expect(result.status).toBe(200);
		const updated = result.body as ResourceType;
		expect(updated.version).toBe(2);
		expect(updated.flowConfig.cancellation.allowedUntilMinutesBefore).toBe(30);
	});

	it('409s with STALE_VERSION when baseVersion is old', () => {
		const result = updateResourceTypeOp(PHONE_BOOTH_TYPE_ID, {
			baseVersion: 0,
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
				cancellation: { allowedUntilMinutesBefore: 30 },
			},
			availabilityConfig: { slotMinutes: 15 },
		});

		expect(result.status).toBe(409);
		expect((result.body as { code: string }).code).toBe('STALE_VERSION');
	});

	it('404s for an unknown resource type', () => {
		const result = updateResourceTypeOp(UNKNOWN_ID, {
			baseVersion: 1,
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
				cancellation: { allowedUntilMinutesBefore: 30 },
			},
			availabilityConfig: { slotMinutes: 15 },
		});

		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});
});

describe('getResourceTypeOp', () => {
	it('returns the resource type when found', () => {
		const result = getResourceTypeOp(PHONE_BOOTH_TYPE_ID);
		expect(result.status).toBe(200);
		expect((result.body as ResourceType).id).toBe(PHONE_BOOTH_TYPE_ID);
	});

	it('404s for an unknown resource type id', () => {
		const result = getResourceTypeOp(UNKNOWN_ID);
		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});
});

describe('createResourceOp', () => {
	it('404s when the resource type does not exist', () => {
		const result = createResourceOp({
			resourceTypeId: UNKNOWN_ID,
			siteId: DEMO_SITE_ID,
			label: 'Ghost resource',
		});

		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});
});

describe('getResourceOp', () => {
	it('returns the resource when found', () => {
		const result = getResourceOp(PHONE_BOOTH_1_ID);
		expect(result.status).toBe(200);
		expect((result.body as { id: string }).id).toBe(PHONE_BOOTH_1_ID);
	});

	it('404s for an unknown resource id', () => {
		const result = getResourceOp(UNKNOWN_ID);
		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});
});

describe('listResourcesOp', () => {
	it('filters by siteId', () => {
		const matching = listResourcesOp({ siteId: DEMO_SITE_ID });
		expect(matching.body.data.length).toBeGreaterThan(0);
		expect(matching.body.data.every((resource) => resource.siteId === DEMO_SITE_ID)).toBe(true);

		const nonMatching = listResourcesOp({ siteId: UNKNOWN_ID });
		expect(nonMatching.body.data).toEqual([]);
	});
});

describe('findResource / findResourceType', () => {
	it('returns the record when it exists', () => {
		expect(findResource(PHONE_BOOTH_1_ID)?.id).toBe(PHONE_BOOTH_1_ID);
		expect(findResourceType(MEETING_ROOM_TYPE_ID)?.id).toBe(MEETING_ROOM_TYPE_ID);
	});

	it('returns undefined when the record does not exist', () => {
		expect(findResource(UNKNOWN_ID)).toBeUndefined();
		expect(findResourceType(UNKNOWN_ID)).toBeUndefined();
	});

	it('finds a resource belonging to a different seeded type too', () => {
		expect(findResource(MEETING_ROOM_A_ID)?.resourceTypeId).toBe(MEETING_ROOM_TYPE_ID);
	});
});

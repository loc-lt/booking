import { beforeEach, describe, expect, it } from 'vitest';
import type { ResourceType } from '../generated/models';
import {
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	findResource,
	findResourceType,
	getResourceOp,
	getResourceTypeOp,
	getSiteOp,
	listResourcesOp,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	PHONE_BOOTH_1_ID,
	PHONE_BOOTH_TYPE_ID,
	resetResourceTypesState,
	updateResourceTypeOp,
} from './resourceTypesOperations';

const UNKNOWN_ID = '00000000-0000-7000-8000-000000000000';

beforeEach(() => {
	resetResourceTypesState();
});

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

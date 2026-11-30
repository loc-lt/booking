import { beforeEach, expect, it } from 'vitest';
import type { Booking, Extra, Resource, ResourceType } from '../generated/models';
import { createBookingOp, listAllBookings, resetBookingsState } from './bookingsOperations';
import { saveExtraOp } from './extrasOperations';
import {
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	findResource,
	findResourceType,
	HANOI_SITE_ID,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	updateResourceOp,
	updateResourceTypeOp,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function setup() {
	const original = findResourceType(
		findResource(PHONE_BOOTH_1_ID)?.resourceTypeId ?? '',
	) as ResourceType;
	const type = createResourceTypeOp({
		key: 'editable',
		label: 'Editable',
		flowConfig: original.flowConfig,
		availabilityConfig: original.availabilityConfig,
		fields: [{ key: 'floor', label: 'Floor', type: 'integer' }],
	}).body as ResourceType;
	const resource = createResourceOp({
		resourceTypeId: type.id,
		siteId: DEMO_SITE_ID,
		label: 'Room',
		customFieldValues: { floor: 1 },
	}).body as Resource;
	return { type, resource };
}
it('edits details and values, rejects stale edits and invalid values', () => {
	const { resource } = setup();
	expect(
		updateResourceOp(resource.id, {
			label: 'Renamed',
			capacity: 6,
			customFieldValues: { floor: 2 },
			baseUpdatedAt: resource.updatedAt,
		}),
	).toMatchObject({
		status: 200,
		body: { label: 'Renamed', capacity: 6, customFieldValues: { floor: 2 } },
	});
	expect(
		updateResourceOp(resource.id, { label: 'Stale', baseUpdatedAt: resource.updatedAt }).status,
	).toBe(409);
	expect(updateResourceOp(resource.id, { customFieldValues: { floor: 'two' } }).status).toBe(422);
});
it('renames field definitions without changing keys and archives without losing stored values', () => {
	const { type, resource } = setup();
	const edited = updateResourceTypeOp(type.id, {
		baseVersion: type.version,
		baseUpdatedAt: type.updatedAt,
		label: 'Offices',
		fields: [{ key: 'floor', label: 'Level', type: 'integer' }],
	}).body as ResourceType;
	expect(edited).toMatchObject({
		label: 'Offices',
		key: 'editable',
		fields: [{ key: 'floor', label: 'Level' }],
	});
	expect(
		updateResourceTypeOp(type.id, {
			baseVersion: type.version,
			baseUpdatedAt: type.updatedAt,
			label: 'Stale',
		}).status,
	).toBe(409);
	expect(
		updateResourceTypeOp(type.id, {
			baseVersion: edited.version,
			baseUpdatedAt: edited.updatedAt,
			fields: [{ key: 'floor', label: 'Level', type: 'text' }],
		}).status,
	).toBe(422);
	const archived = updateResourceTypeOp(type.id, {
		baseVersion: edited.version,
		baseUpdatedAt: edited.updatedAt,
		fields: [],
	}).body as ResourceType;
	expect(updateResourceOp(resource.id, { customFieldValues: {} })).toMatchObject({
		body: { customFieldValues: { floor: 1 } },
	});
	expect(
		updateResourceTypeOp(type.id, {
			baseVersion: archived.version,
			baseUpdatedAt: archived.updatedAt,
			fields: type.fields,
		}).status,
	).toBe(422);
});
it('moves resources, clearing site-specific overrides and retaining their details', () => {
	const { resource } = setup();
	const service = saveExtraOp({
		name: 'Snack',
		kind: 'item',
		siteId: DEMO_SITE_ID,
		active: true,
		maxQuantity: 3,
		unitPriceMinor: 0,
	}).body as Extra;
	updateResourceOp(resource.id, { extraIds: [service.id] });
	expect(updateResourceOp(resource.id, { siteId: HANOI_SITE_ID })).toMatchObject({
		status: 200,
		body: {
			siteId: HANOI_SITE_ID,
			additionalExtraIds: [],
			extraIds: [],
			customFieldValues: { floor: 1 },
		},
	});
});
it('refuses moves with reservations or linked equipment services', () => {
	const { resource } = setup();
	const booking = createBookingOp(
		{
			resourceId: resource.id,
			start: '2026-12-22T09:00:00+07:00',
			end: '2026-12-22T09:30:00+07:00',
		},
		'move-test',
	);
	expect(booking.status).toBe(201);
	expect((booking.body as Booking).siteId).toBe(DEMO_SITE_ID);
	expect(updateResourceOp(resource.id, { siteId: HANOI_SITE_ID }, listAllBookings()).status).toBe(
		422,
	);
	const other = createResourceOp({
		resourceTypeId: resource.resourceTypeId,
		siteId: DEMO_SITE_ID,
		label: 'Equipment',
	}).body as Resource;
	saveExtraOp({
		siteId: DEMO_SITE_ID,
		name: 'Equipment',
		kind: 'resource',
		resourceId: other.id,
		active: false,
		maxQuantity: 1,
		unitPriceMinor: 0,
	});
	expect(updateResourceOp(other.id, { siteId: HANOI_SITE_ID }).status).toBe(422);
});

import { beforeEach, expect, it } from 'vitest';
import type {
	Booking,
	BulkResourceActionResponse,
	Resource,
	ResourceType,
} from '../generated/models';
import { createBookingOp, listAllBookings, resetBookingsState } from './bookingsOperations';
import {
	bulkResourceActionOp,
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	findResource,
	findResourceType,
	getResourceOp,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function setup() {
	const base = findResourceType(
		findResource(PHONE_BOOTH_1_ID)?.resourceTypeId ?? '',
	) as ResourceType;
	const type = createResourceTypeOp({
		key: 'bulk',
		label: 'Bulk',
		fields: [],
		flowConfig: base.flowConfig,
		availabilityConfig: base.availabilityConfig,
	}).body as ResourceType;
	const rows = ['One', 'Two'].map(
		(label) =>
			createResourceOp({ resourceTypeId: type.id, siteId: DEMO_SITE_ID, label }).body as Resource,
	);
	return rows as [Resource, Resource];
}
it('keeps partial successes and returns results in requested order', () => {
	const [free, booked] = setup();
	const booking = createBookingOp(
		{ resourceId: booked.id, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T09:30:00+07:00' },
		'bulk',
	).body as Booking;
	expect(booking.id).toBeTruthy();
	const response = bulkResourceActionOp(
		{ action: 'delete', resourceIds: [booked.id, free.id] },
		listAllBookings(),
	);
	expect(response.status).toBe(200);
	expect((response.body as BulkResourceActionResponse).results).toMatchObject([
		{ resourceId: booked.id, outcome: 'failed', code: 'INVALID_TRANSITION' },
		{ resourceId: free.id, outcome: 'updated' },
	]);
	expect(getResourceOp(free.id).status).toBe(404);
	expect(getResourceOp(booked.id).status).toBe(200);
});
it('treats status no-ops as unchanged and validates unique canonical ids', () => {
	const [one, two] = setup();
	const resourceIds = [one.id, two.id];
	expect(
		(
			bulkResourceActionOp({ action: 'activate', resourceIds }).body as BulkResourceActionResponse
		).results.every((row) => row.outcome === 'unchanged'),
	).toBe(true);
	expect(
		(
			bulkResourceActionOp({ action: 'deactivate', resourceIds }).body as BulkResourceActionResponse
		).results.every((row) => row.outcome === 'updated'),
	).toBe(true);
	expect(bulkResourceActionOp({ action: 'delete', resourceIds: [] }).status).toBe(422);
	expect(
		bulkResourceActionOp({ action: 'delete', resourceIds: [one.id, one.id.toUpperCase()] }).status,
	).toBe(422);
});

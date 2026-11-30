import { beforeEach, expect, it } from 'vitest';
import type { Booking, Resource, ResourceType } from '../generated/models';
import {
	cancelOp,
	createBookingOp,
	getBookingOp,
	listAllBookings,
	resetBookingsState,
} from './bookingsOperations';
import { saveExtraOp } from './extrasOperations';
import {
	activateResourceOp,
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	deleteResourceOp,
	deleteResourceTypeOp,
	findResource,
	findResourceType,
	getResourceOp,
	getResourceTypeOp,
	HANOI_SITE_ID,
	listResourcesOp,
	listResourceTypesOp,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function setup(siteId = DEMO_SITE_ID) {
	const original = findResourceType(
		findResource(PHONE_BOOTH_1_ID)?.resourceTypeId ?? '',
	) as ResourceType;
	const type = createResourceTypeOp({
		key: 'deletable',
		label: 'Deletable',
		fields: [],
		flowConfig: original.flowConfig,
		availabilityConfig: original.availabilityConfig,
	}).body as ResourceType;
	const resource = createResourceOp({ resourceTypeId: type.id, siteId, label: 'Delete me' })
		.body as Resource;
	return { type, resource };
}
it('blocks deletion with bookings, preserves cancelled history, and rejects archived resources', () => {
	const { type, resource } = setup();
	const body = {
		resourceId: resource.id,
		start: '2026-12-22T09:00:00+07:00',
		end: '2026-12-22T09:30:00+07:00',
	};
	const booking = createBookingOp(body, 'book').body as Booking;
	expect(deleteResourceOp(resource.id, listAllBookings()).status).toBe(409);
	expect(cancelOp(booking.id).status).toBe(200);
	expect(deleteResourceOp(resource.id, listAllBookings()).status).toBe(204);
	expect(getResourceOp(resource.id).status).toBe(404);
	expect(activateResourceOp(resource.id).status).toBe(404);
	expect(createBookingOp(body, 'book-again').status).toBe(404);
	expect(listResourcesOp({}).body.data.some((row) => row.id === resource.id)).toBe(false);
	expect(deleteResourceTypeOp(type.id).status).toBe(204);
	expect(getResourceTypeOp(type.id).status).toBe(404);
	expect(listResourceTypesOp({}).body.data.some((row) => row.id === type.id)).toBe(false);
	expect(
		createResourceOp({ resourceTypeId: type.id, siteId: DEMO_SITE_ID, label: 'No' }).status,
	).toBe(404);
	expect(getBookingOp(booking.id)).toMatchObject({
		status: 200,
		body: { status: 'cancelled', resourceId: resource.id },
	});
});
it('blocks type deletion across sites and resource deletion with inactive equipment links', () => {
	const { type, resource } = setup(HANOI_SITE_ID);
	expect(deleteResourceTypeOp(type.id).status).toBe(409);
	expect(
		saveExtraOp({
			name: 'Equipment',
			kind: 'resource',
			resourceId: resource.id,
			siteId: HANOI_SITE_ID,
			unitPriceMinor: 0,
			maxQuantity: 1,
			active: false,
		}).status,
	).toBe(201);
	expect(deleteResourceOp(resource.id).status).toBe(409);
});

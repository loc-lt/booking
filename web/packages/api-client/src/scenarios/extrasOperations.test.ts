import { beforeEach, expect, it } from 'vitest';
import type { Booking, Extra } from '../generated/models';
import {
	cancelOp,
	createBookingOp,
	getBookingOp,
	previewBookingOp,
	resetBookingsState,
} from './bookingsOperations';
import { saveExtraOp } from './extrasOperations';
import {
	DEMO_SITE_ID,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	updateResourceOp,
} from './resourceTypesOperations';

const PHONE_BOOTH_2_ID = '0193f4c3-0a1b-7f2c-8d3e-4c2e9f8a7b6d';
const range = { start: '2026-12-21T09:00:00+07:00', end: '2026-12-21T09:30:00+07:00' };
beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function setup() {
	const result = saveExtraOp({
		siteId: DEMO_SITE_ID,
		name: 'Equipment',
		kind: 'resource',
		resourceId: PHONE_BOOTH_2_ID,
		maxQuantity: 1,
		unitPriceMinor: 2500,
		active: true,
	});
	expect(result.status).toBe(201);
	const extra = result.body as Extra;
	expect(updateResourceOp(PHONE_BOOTH_1_ID, { extraIds: [extra.id] }).status).toBe(200);
	return {
		extra,
		request: {
			resourceId: PHONE_BOOTH_1_ID,
			...range,
			extras: [{ extraId: extra.id, quantity: 1 }],
		},
	};
}
it('previews without reservations, snapshots the price, and releases equipment on cancellation', () => {
	const { extra, request } = setup();
	expect(previewBookingOp(request)).toMatchObject({
		status: 200,
		body: { price: { amountMinor: 2500 } },
	});
	const created = createBookingOp(request, 'bundle');
	expect(created.status).toBe(201);
	const booking = created.body as Booking;
	expect(createBookingOp({ resourceId: PHONE_BOOTH_2_ID, ...range }, 'equipment')).toMatchObject({
		status: 409,
	});
	saveExtraOp({ ...extra, name: 'Changed', unitPriceMinor: 9000 }, extra.id);
	expect(getBookingOp(booking.id)).toMatchObject({
		body: { extras: [{ name: 'Equipment', unitPriceMinor: 2500 }] },
	});
	expect(cancelOp(booking.id).status).toBe(200);
	expect(createBookingOp({ resourceId: PHONE_BOOTH_2_ID, ...range }, 'equipment')).toMatchObject({
		status: 201,
	});
});
it('fails a bundle without reserving its primary resource when equipment is occupied', () => {
	const { request } = setup();
	expect(createBookingOp({ resourceId: PHONE_BOOTH_2_ID, ...range }, 'equipment').status).toBe(201);
	expect(createBookingOp(request, 'bundle').status).toBe(409);
	expect(createBookingOp({ ...request, extras: [] }, 'room-only').status).toBe(201);
});
it('rejects duplicate extras and changed reviewed totals', () => {
	const { request } = setup();
	expect(
		createBookingOp({ ...request, extras: [...request.extras, ...request.extras] }, 'duplicate')
			.status,
	).toBe(422);
	expect(createBookingOp({ ...request, expectedTotalMinor: 1 }, 'price').status).toBe(422);
});

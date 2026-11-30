import { beforeEach, expect, it } from 'vitest';
import type { Extra, Resource } from '../generated/models';
import { previewBookingOp, resetBookingsState } from './bookingsOperations';
import {
	getResourceTypeServicesOp,
	saveExtraOp,
	setResourceTypeServicesOp,
} from './extrasOperations';
import {
	createResourceOp,
	DEMO_SITE_ID,
	findResource,
	getResourceOp,
	listResourcesOp,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	updateResourceOp,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function setup() {
	const resource = findResource(PHONE_BOOTH_1_ID) as Resource;
	const service = saveExtraOp({
		siteId: DEMO_SITE_ID,
		name: 'Cleaning',
		kind: 'service',
		active: true,
		unitPriceMinor: 2500,
		maxQuantity: 3,
	}).body as Extra;
	const set = (extraIds: string[], baseVersion: number) =>
		setResourceTypeServicesOp(resource.resourceTypeId, resource.siteId, { extraIds, baseVersion });
	return { resource, service, set };
}
it('inherits dynamically across reads and creation, preserves additions/exclusions, and resets', () => {
	const { resource, service, set } = setup();
	expect(set([service.id], 0).status).toBe(200);
	expect(getResourceOp(resource.id)).toMatchObject({
		body: { extraIds: [service.id], additionalExtraIds: [], inheritedExtraIds: [service.id] },
	});
	expect(
		listResourcesOp({
			resourceTypeId: resource.resourceTypeId,
			siteId: resource.siteId,
		}).body.data.every((row) => row.extraIds?.includes(service.id)),
	).toBe(true);
	expect(
		createResourceOp({
			resourceTypeId: resource.resourceTypeId,
			siteId: resource.siteId,
			label: 'New',
		}),
	).toMatchObject({ body: { extraIds: [service.id] } });
	expect(updateResourceOp(resource.id, { excludedExtraIds: [service.id] })).toMatchObject({
		body: { extraIds: [] },
	});
	expect(set([], 1).status).toBe(200);
	expect(set([service.id], 2).status).toBe(200);
	expect(findResource(resource.id)?.extraIds).toEqual([]);
	expect(updateResourceOp(resource.id, { excludedExtraIds: [], extraIds: [] })).toMatchObject({
		body: { extraIds: [service.id] },
	});
	expect(updateResourceOp(resource.id, { extraIds: [service.id] }).status).toBe(200);
	expect(set([], 3).status).toBe(200);
	expect(findResource(resource.id)?.extraIds).toEqual([service.id]);
});
it('rejects stale writes and invalid services without losing defaults', () => {
	const { resource, service, set } = setup();
	expect(set([service.id], 0).status).toBe(200);
	expect(set([], 0)).toMatchObject({ status: 409, body: { code: 'STALE_VERSION' } });
	expect(set(['missing'], 1).status).toBe(422);
	expect(getResourceTypeServicesOp(resource.resourceTypeId, resource.siteId)).toMatchObject({
		body: { extraIds: [service.id], version: 1 },
	});
});
it('uses inherited offerings for quotes and rejects excluded or inactive services', () => {
	const { resource, service, set } = setup();
	set([service.id], 0);
	const request = {
		resourceId: resource.id,
		start: '2026-12-21T09:00:00+07:00',
		end: '2026-12-21T09:30:00+07:00',
		extras: [{ extraId: service.id, quantity: 2 }],
	};
	expect(previewBookingOp(request)).toMatchObject({
		status: 200,
		body: { price: { amountMinor: 5000 } },
	});
	updateResourceOp(resource.id, { excludedExtraIds: [service.id] });
	expect(previewBookingOp(request).status).toBe(422);
	updateResourceOp(resource.id, { excludedExtraIds: [] });
	saveExtraOp({ ...service, active: false }, service.id);
	expect(findResource(resource.id)?.extraIds).toEqual([service.id]);
	expect(previewBookingOp(request).status).toBe(422);
});
it('does not inherit an equipment reservation targeting the primary resource', () => {
	const { resource, set } = setup();
	const equipment = saveExtraOp({
		siteId: resource.siteId,
		name: 'Equipment',
		kind: 'resource',
		resourceId: resource.id,
		active: true,
		unitPriceMinor: 0,
		maxQuantity: 1,
	}).body as Extra;
	expect(set([equipment.id], 0).status).toBe(200);
	expect(findResource(resource.id)?.extraIds).toEqual([]);
});

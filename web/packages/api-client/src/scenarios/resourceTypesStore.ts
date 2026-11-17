import { delay, HttpResponse, http } from 'msw';
import type {
	CreateResourceRequest,
	CreateResourceTypeRequest,
	CreateSiteRequest,
	SetOpeningHoursRequest,
	SetResourceMaintenanceRequest,
	UpdateResourceRequest,
	UpdateResourceTypeRequest,
	UpdateSiteRequest,
} from '../generated/models';
import { listAllBookings } from './bookingsOperations';
import {
	activateResourceOp,
	closeSiteOp,
	createResourceOp,
	createResourceTypeOp,
	createSiteOp,
	deactivateResourceOp,
	deleteResourceHoursOp,
	getResourceHoursOp,
	getResourceOp,
	getResourceTypeOp,
	getSiteHoursOp,
	getSiteOp,
	listResourcesOp,
	listResourceTypesOp,
	listSitesOp,
	reopenSiteOp,
	resetResourceTypesState,
	setResourceHoursOp,
	setResourceMaintenanceOp,
	setSiteHoursOp,
	updateResourceOp,
	updateResourceTypeOp,
	updateSiteOp,
} from './resourceTypesOperations';

/**
 * In-browser MSW adapter over resourceTypesOperations.ts, for solo dev (one
 * tab, mocks reset on reload) and tests. For a shared backend across apps,
 * see mock-server/, which calls the same operations over real HTTP.
 */

/** Restores the seeded resource types and resources. Call between tests. */
export function resetResourceTypesScenario(): void {
	resetResourceTypesState();
}

function json(result: { status: number; body: unknown }) {
	return HttpResponse.json(result.body as Parameters<typeof HttpResponse.json>[0], {
		status: result.status,
	});
}

export const resourceTypesScenarioHandlers = [
	http.get('*/resource-types', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listResourceTypesOp({
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.post('*/resource-types', async ({ request }) => {
		const requestBody = (await request.json()) as CreateResourceTypeRequest;
		await delay(300);
		return json(createResourceTypeOp(requestBody));
	}),

	http.get('*/resource-types/:resourceTypeId', async ({ params }) => {
		await delay(300);
		return json(getResourceTypeOp(params.resourceTypeId as string));
	}),

	http.patch('*/resource-types/:resourceTypeId', async ({ params, request }) => {
		const requestBody = (await request.json()) as UpdateResourceTypeRequest;
		await delay(300);
		return json(updateResourceTypeOp(params.resourceTypeId as string, requestBody));
	}),

	http.get('*/resources', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listResourcesOp({
				resourceTypeId: url.searchParams.get('resourceTypeId'),
				siteId: url.searchParams.get('siteId'),
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.post('*/resources', async ({ request }) => {
		const requestBody = (await request.json()) as CreateResourceRequest;
		await delay(300);
		return json(createResourceOp(requestBody));
	}),

	http.get('*/resources/:resourceId', async ({ params }) => {
		await delay(300);
		return json(getResourceOp(params.resourceId as string));
	}),

	http.patch('*/resources/:resourceId', async ({ params, request }) => {
		const requestBody = (await request.json()) as UpdateResourceRequest;
		await delay(300);
		return json(updateResourceOp(params.resourceId as string, requestBody));
	}),

	http.post('*/resources/:resourceId/maintenance', async ({ params, request }) => {
		const requestBody = (await request.json()) as SetResourceMaintenanceRequest;
		await delay(300);
		return json(setResourceMaintenanceOp(params.resourceId as string, requestBody));
	}),

	http.post('*/resources/:resourceId/activate', async ({ params }) => {
		await delay(300);
		return json(activateResourceOp(params.resourceId as string));
	}),

	http.post('*/resources/:resourceId/deactivate', async ({ params }) => {
		await delay(300);
		return json(deactivateResourceOp(params.resourceId as string));
	}),

	http.get('*/resources/:resourceId/hours', async ({ params }) => {
		await delay(300);
		return json(getResourceHoursOp(params.resourceId as string));
	}),

	http.put('*/resources/:resourceId/hours', async ({ params, request }) => {
		const requestBody = (await request.json()) as SetOpeningHoursRequest;
		await delay(300);
		return json(setResourceHoursOp(params.resourceId as string, requestBody));
	}),

	http.delete('*/resources/:resourceId/hours', async ({ params }) => {
		await delay(300);
		return json(deleteResourceHoursOp(params.resourceId as string));
	}),

	http.get('*/sites', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listSitesOp({
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.post('*/sites', async ({ request }) => {
		const requestBody = (await request.json()) as CreateSiteRequest;
		await delay(300);
		return json(createSiteOp(requestBody));
	}),

	http.get('*/sites/:siteId', async ({ params }) => {
		await delay(300);
		return json(getSiteOp(params.siteId as string));
	}),

	http.patch('*/sites/:siteId', async ({ params, request }) => {
		const requestBody = (await request.json()) as UpdateSiteRequest;
		await delay(300);
		return json(updateSiteOp(params.siteId as string, requestBody));
	}),

	http.get('*/sites/:siteId/hours', async ({ params }) => {
		await delay(300);
		return json(getSiteHoursOp(params.siteId as string));
	}),

	http.put('*/sites/:siteId/hours', async ({ params, request }) => {
		const requestBody = (await request.json()) as SetOpeningHoursRequest;
		await delay(300);
		return json(setSiteHoursOp(params.siteId as string, requestBody));
	}),

	http.post('*/sites/:siteId/close', async ({ params }) => {
		await delay(300);
		return json(closeSiteOp(params.siteId as string, listAllBookings()));
	}),

	http.post('*/sites/:siteId/reopen', async ({ params }) => {
		await delay(300);
		return json(reopenSiteOp(params.siteId as string));
	}),
];

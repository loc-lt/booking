import { delay, HttpResponse, http } from 'msw';
import type { CreateAvailabilityExceptionRequest } from '../generated/models';
import {
	createAvailabilityExceptionOp,
	deleteAvailabilityExceptionOp,
	listAvailabilityExceptionsOp,
	resetAvailabilityExceptionsState,
} from './availabilityExceptionsOperations';
import { listAllBookings } from './bookingsOperations';

/**
 * In-browser MSW adapter over availabilityExceptionsOperations.ts, for solo
 * dev (one tab, mocks reset on reload) and tests. For a shared backend
 * across apps, see mock-server/, which calls the same operations over real
 * HTTP.
 *
 * Like resourceTypesStore.ts/bookingsStore.ts/rulesStore.ts/paymentsStore.ts,
 * this is hand-written against the operations module rather than the
 * generated `availability.msw.ts` (random/canned faker data, not stateful)
 * — see docs/frontend.md's "Mocks" section.
 */

/** Restores the seeded availability exceptions. Call between tests. */
export function resetAvailabilityExceptionsScenario(): void {
	resetAvailabilityExceptionsState();
}

function json(result: { status: number; body: unknown; headers?: Record<string, string> }) {
	return HttpResponse.json(result.body as Parameters<typeof HttpResponse.json>[0], {
		status: result.status,
		headers: result.headers,
	});
}

export const availabilityExceptionsScenarioHandlers = [
	http.get('*/availability-exceptions', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listAvailabilityExceptionsOp({
				siteId: url.searchParams.get('siteId'),
				resourceTypeId: url.searchParams.get('resourceTypeId'),
				resourceId: url.searchParams.get('resourceId'),
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.post('*/availability-exceptions', async ({ request }) => {
		const requestBody = (await request.json()) as CreateAvailabilityExceptionRequest;
		await delay(300);
		return json(createAvailabilityExceptionOp(requestBody, listAllBookings()));
	}),

	http.delete('*/availability-exceptions/:exceptionId', async ({ params }) => {
		await delay(300);
		return json(deleteAvailabilityExceptionOp(params.exceptionId as string));
	}),
];

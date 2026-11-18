import { delay, HttpResponse, http } from 'msw';
import type { CreateRuleRequest, RuleImpactRequest, UpdateRuleRequest } from '../generated/models';
import { ruleImpactOp } from './bookingsOperations';
import {
	createRuleOp,
	deleteRuleOp,
	listRulesOp,
	resetRulesState,
	updateRuleOp,
} from './rulesOperations';

/**
 * In-browser MSW adapter over rulesOperations.ts, for solo dev (one tab,
 * mocks reset on reload) and tests. For a shared backend across apps, see
 * mock-server/, which calls the same operations over real HTTP.
 */

/** Restores the seeded rules. Call between tests. */
export function resetRulesScenario(): void {
	resetRulesState();
}

function json(result: { status: number; body: unknown }) {
	return HttpResponse.json(result.body as Parameters<typeof HttpResponse.json>[0], {
		status: result.status,
	});
}

export const rulesScenarioHandlers = [
	http.get('*/rules', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listRulesOp({
				consequence: url.searchParams.get('consequence'),
				siteId: url.searchParams.get('siteId'),
				resourceTypeId: url.searchParams.get('resourceTypeId'),
				resourceId: url.searchParams.get('resourceId'),
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.post('*/rules', async ({ request }) => {
		const requestBody = (await request.json()) as CreateRuleRequest;
		await delay(300);
		return json(createRuleOp(requestBody));
	}),

	http.patch('*/rules/:ruleId', async ({ params, request }) => {
		const requestBody = (await request.json()) as UpdateRuleRequest;
		await delay(300);
		return json(updateRuleOp(params.ruleId as string, requestBody));
	}),

	http.delete('*/rules/:ruleId', async ({ params }) => {
		await delay(300);
		return json(deleteRuleOp(params.ruleId as string));
	}),

	http.post('*/rules/impact', async ({ request }) => {
		const requestBody = (await request.json()) as RuleImpactRequest;
		await delay(150);
		return json(ruleImpactOp(requestBody));
	}),
];

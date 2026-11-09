import { delay, HttpResponse, http } from 'msw';
import type {
	MarkPaymentPaidRequest,
	MarkRefundSucceededRequest,
	Payment,
} from '../generated/models';
import { onPaymentPaid } from './bookingsOperations';
import {
	getPaymentOp,
	listPaymentsNeedingReconciliationOp,
	markPaymentPaidOp,
	markRefundSucceededOp,
	receivePaymentWebhookOp,
	resetPaymentsState,
} from './paymentsOperations';

/**
 * In-browser MSW adapter over paymentsOperations.ts, for solo dev (one tab,
 * mocks reset on reload) and tests. For a shared backend across apps, see
 * mock-server/, which calls the same operations over real HTTP.
 *
 * Like resourceTypesStore.ts/bookingsStore.ts/rulesStore.ts, this is
 * hand-written against the operations module rather than the generated
 * `payments.msw.ts` (random/canned faker data, not stateful) — see
 * docs/frontend.md's "Mocks" section.
 */

/** Restores the (empty) payment/refund state. Call between tests. */
export function resetPaymentsScenario(): void {
	resetPaymentsState();
}

function json(result: { status: number; body: unknown; headers?: Record<string, string> }) {
	return HttpResponse.json(result.body as Parameters<typeof HttpResponse.json>[0], {
		status: result.status,
		headers: result.headers,
	});
}

export const paymentsScenarioHandlers = [
	// Registered before the `:paymentId` route below so "reconciliation" isn't
	// matched as a payment id (same ordering concern as bookingsStore.ts's
	// list-before-get-by-id).
	http.get('*/payments/reconciliation', async ({ request }) => {
		await delay(300);
		const url = new URL(request.url);
		return json(
			listPaymentsNeedingReconciliationOp({
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor'),
			}),
		);
	}),

	http.get('*/payments/:paymentId', async ({ params }) => {
		await delay(300);
		return json(getPaymentOp(params.paymentId as string));
	}),

	http.post('*/payments/:paymentId/mark-paid', async ({ params, request }) => {
		const requestBody = (await request.json()) as MarkPaymentPaidRequest;
		await delay(300);
		const result = markPaymentPaidOp(params.paymentId as string, requestBody);
		// `mode: "confirm"`'s awaiting_payment gate (bookingsOperations.ts's
		// `onPaymentPaid`) resumes once the linked booking's payment is marked
		// paid — orchestrated here since paymentsOperations.ts can't import
		// bookingsOperations.ts back (see that file's own comment).
		if (result.status === 200) onPaymentPaid((result.body as Payment).bookingId);
		return json(result);
	}),

	http.post('*/refunds/:refundId/mark-succeeded', async ({ params, request }) => {
		const requestBody = (await request.json()) as MarkRefundSucceededRequest;
		await delay(300);
		return json(markRefundSucceededOp(params.refundId as string, requestBody));
	}),

	// `security: []` in the contract — unauthenticated like any gateway
	// webhook, verified by the gateway's own signature instead of a bearer
	// token. Nothing in this mock checks a signature; see
	// receivePaymentWebhookOp's own comment.
	http.post('*/webhooks/payments/:gateway/tenants/:tenantId', async ({ params, request }) => {
		const requestBody = await request.json();
		await delay(300);
		return json(
			receivePaymentWebhookOp(params.gateway as string, params.tenantId as string, requestBody),
		);
	}),
];

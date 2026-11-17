import type {
	MarkPaymentPaidRequest,
	MarkRefundSucceededRequest,
	Payment,
	PaymentPolicy,
	Refund,
} from '../generated/models';
import { isoStringAtOffset, nowInSiteOffset } from '../timezone';
import { uuidv7 } from '../uuid';
import {
	DEMO_PAYMENT_HOLD_MINUTES,
	DEMO_SITE_TIMEZONE_OFFSET,
	type OperationResult,
	paginate,
} from './resourceTypesOperations';

/**
 * Transport-agnostic payment/refund operations: the same demo "backend"
 * logic used by the in-browser MSW scenario (paymentsStore.ts, for solo dev
 * and tests) and by the shared mock server (mock-server/, so console and
 * member see each other's data). Kept framework-free so both can call it.
 *
 * This module is genuinely new surface (contracts/openapi.yaml's payments
 * module, built before any backend exists for it) — no seed data, since no
 * existing seeded resource type carried a payment policy until this pass
 * added one to the sports court's (see resourceTypesOperations.ts's
 * SPORTS_COURT_TYPE_ID seed). The seeded Court 1 booking carries one pending
 * payment so payment details are visible before a member creates another;
 * all later payments/refunds come from `createPaymentForBooking` or
 * `createRefundForPayment` below.
 */

/** This tenant's seeded site is in Vietnam (resourceTypesOperations.ts's DEMO_SITE_TIMEZONE) — VND is the natural currency for amounts quoted in minor units here. */
const DEMO_CURRENCY = 'VND';

/** Shared with bookingsOperations.ts's seeded Court 1 booking. */
export const DEMO_COURT_PAYMENT_ID = 'e5ff5c7b-d3ea-4df8-9c28-ae433c8dd5da';
const DEMO_COURT_BOOKING_ID = '06364cc3-eea0-474a-af58-c86c15e8f0cf';

function seedPayments(): Payment[] {
	const nowMs = Date.now();
	return [
		{
			id: DEMO_COURT_PAYMENT_ID,
			bookingId: DEMO_COURT_BOOKING_ID,
			status: 'pending',
			amountMinor: 50000,
			refundedAmountMinor: 0,
			currency: DEMO_CURRENCY,
			expiresAt: isoStringAtOffset(
				nowMs + DEMO_PAYMENT_HOLD_MINUTES * 60_000,
				DEMO_SITE_TIMEZONE_OFFSET,
			),
			createdAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			updatedAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
		},
	];
}

let payments: Payment[] = seedPayments();
let refunds: Refund[] = [];

/** Restores the seeded payment/refund state. Call between tests. */
export function resetPaymentsState(): void {
	payments = seedPayments();
	refunds = [];
}

function notFound(detail: string): OperationResult<unknown> {
	return {
		status: 404,
		body: { type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND', detail },
	};
}

function invalidTransition(detail: string): OperationResult<unknown> {
	return {
		status: 409,
		body: {
			type: 'about:blank',
			title: 'Invalid transition',
			status: 409,
			code: 'INVALID_TRANSITION',
			detail,
		},
	};
}

/**
 * Creates a `PENDING` payment for a booking whose resource-type policy or a
 * matching `require_payment` rule requires one. Plain (non-`OperationResult`)
 * export, like `findResource`/`findResourceType` in resourceTypesOperations.ts,
 * so bookingsOperations.ts's createBookingOp can call it directly without
 * going through an HTTP-shaped function. This module doesn't import
 * bookingsOperations.ts (nor does resourceTypesOperations.ts, which this file
 * itself imports), so there's no circular import.
 */
export function createPaymentForBooking(bookingId: string, policy: PaymentPolicy): Payment {
	const now = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
	const holdMinutes = policy.holdMinutes ?? 0;
	const payment: Payment = {
		id: uuidv7(),
		bookingId,
		status: 'pending',
		amountMinor: policy.amountMinor ?? 0,
		refundedAmountMinor: 0,
		currency: DEMO_CURRENCY,
		expiresAt: isoStringAtOffset(Date.now() + holdMinutes * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
		createdAt: now,
		updatedAt: now,
	};
	payments = [payment, ...payments];
	return payment;
}

/** Looks up a payment without the `OperationResult` wrapper — for other modules that need to read one, e.g. bookingsOperations.ts's `completeOp` checking whether a `mode: "complete"` booking has a payment left to capture. */
export function findPayment(paymentId: string): Payment | undefined {
	return payments.find((payment) => payment.id === paymentId);
}

/**
 * Marks a payment `paid`, unconditionally — shared by `markPaymentPaidOp`
 * (the desk-cash HTTP action, which guards against an already-`paid`
 * payment itself) and `capturePaymentOnCompletion` below (`mode: "complete"`'s
 * charge-on-completion, which should just no-op if somehow already paid
 * rather than erroring, since nothing a member does should be able to 409).
 */
function setPaymentPaid(paymentId: string, method: string): Payment | undefined {
	const found = payments.find((payment) => payment.id === paymentId);
	if (!found || found.status === 'paid') return found;
	const updated: Payment = {
		...found,
		status: 'paid',
		method,
		updatedAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
	};
	payments = payments.map((payment) => (payment.id === updated.id ? updated : payment));
	return updated;
}

/**
 * `mode: "complete"`'s "charged for actual usage on completion"
 * (docs/domain/booking.md) — called from bookingsOperations.ts's
 * `completeOp` when a booking with this payment mode actually completes.
 * The payment was already created (`pending`) at submission, carrying the
 * card on file; this is the capture.
 */
export function capturePaymentOnCompletion(paymentId: string): Payment | undefined {
	return setPaymentPaid(paymentId, 'card_on_file');
}

/**
 * Creates a `PENDING` refund against an existing payment. Nothing in this
 * module wires this up automatically — computing a refund from the payment
 * policy's `refundRules` when a paid booking is cancelled is real design
 * work (how payment timing interacts with the nine-status booking lifecycle)
 * explicitly out of scope for this pass. Exported as a plain helper so
 * tests (and, later, whatever implements refund-on-cancel) have a way to
 * create a refund row to mark succeeded via `markRefundSucceededOp`.
 */
export function createRefundForPayment(
	paymentId: string,
	amountMinor: number,
	reasonCode?: string,
): Refund {
	const refund: Refund = {
		id: uuidv7(),
		paymentId,
		status: 'pending',
		amountMinor,
		reasonCode,
		createdAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
	};
	refunds = [refund, ...refunds];
	return refund;
}

export function getPaymentOp(paymentId: string): OperationResult<unknown> {
	const found = payments.find((payment) => payment.id === paymentId);
	return found ? { status: 200, body: found } : notFound('No payment with that id.');
}

/** `MarkPaymentPaidRequest`'s `note` isn't stored on `Payment` — no field exists for it yet. */
export function markPaymentPaidOp(
	paymentId: string,
	_body: MarkPaymentPaidRequest,
): OperationResult<unknown> {
	const found = payments.find((payment) => payment.id === paymentId);
	if (!found) return notFound('No payment with that id.');
	if (found.status === 'paid') {
		return invalidTransition('Payment is already paid.');
	}

	const updated = setPaymentPaid(paymentId, 'desk_cash');
	return { status: 200, body: updated };
}

/**
 * "Needing reconciliation" has no natural trigger in a mock with no real
 * gateway — there's no webhook that can actually fail to arrive. Stand-in
 * rule, clearly a mock simplification: any payment still `PENDING` whose
 * hold (`expiresAt`) has already passed — in a real gateway this is the
 * shape of "a gateway message that didn't resolve automatically" (the slot
 * hold lapsed with no confirm/fail webhook ever received).
 */
export function listPaymentsNeedingReconciliationOp(query: {
	limit?: string | null;
	cursor?: string | null;
}): OperationResult<{ data: Payment[]; nextCursor: string | null }> {
	const nowMs = Date.now();
	const needingReconciliation = payments.filter(
		(payment) =>
			payment.status === 'pending' &&
			payment.expiresAt !== undefined &&
			new Date(payment.expiresAt).getTime() < nowMs,
	);
	return { status: 200, body: paginate(needingReconciliation, query.limit, query.cursor) };
}

/**
 * `MarkRefundSucceededRequest`'s `note` isn't stored on `Refund` — no field
 * exists for it yet (same pattern as `markPaymentPaidOp`'s `note` above).
 */
export function markRefundSucceededOp(
	refundId: string,
	_body: MarkRefundSucceededRequest,
): OperationResult<unknown> {
	const found = refunds.find((refund) => refund.id === refundId);
	if (!found) return notFound('No refund with that id.');
	if (found.status === 'succeeded') {
		return invalidTransition('Refund has already succeeded.');
	}

	const updatedRefund: Refund = { ...found, status: 'succeeded' };
	refunds = refunds.map((refund) => (refund.id === updatedRefund.id ? updatedRefund : refund));

	const payment = payments.find((p) => p.id === found.paymentId);
	if (payment) {
		const refundedAmountMinor = (payment.refundedAmountMinor ?? 0) + found.amountMinor;
		const updatedPayment: Payment = {
			...payment,
			refundedAmountMinor,
			status: refundedAmountMinor >= payment.amountMinor ? 'refunded' : 'refund_pending',
			updatedAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
		};
		payments = payments.map((p) => (p.id === updatedPayment.id ? updatedPayment : p));
	}

	return { status: 200, body: updatedRefund };
}

/**
 * Stub: the real contract doesn't constrain this body's shape (it's
 * gateway-specific), and no real signature verification is possible in a
 * mock. This just accepts anything and acknowledges it — real signature
 * verification and the event-sourced reconciliation state a gateway webhook
 * would actually drive aren't modeled here.
 */
export function receivePaymentWebhookOp(
	_gateway: string,
	_tenantId: string,
	_body: unknown,
): OperationResult<undefined> {
	return { status: 200, body: undefined };
}

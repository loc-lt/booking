import { beforeEach, describe, expect, it } from 'vitest';
import type {
	Booking,
	CreateResourceTypeRequest,
	Payment,
	PaymentPolicy,
	Refund,
} from '../generated/models';
import { isoStringAtOffset } from '../timezone';
import {
	approveOp,
	checkInOp,
	completeOp,
	createBookingOp,
	getBookingOp,
	onPaymentPaid,
	resetBookingsState,
} from './bookingsOperations';
import {
	createPaymentForBooking,
	createRefundForPayment,
	getPaymentOp,
	listPaymentsNeedingReconciliationOp,
	markPaymentPaidOp,
	markRefundSucceededOp,
	receivePaymentWebhookOp,
	resetPaymentsState,
} from './paymentsOperations';
import {
	COURT_1_ID,
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	DEMO_SITE_TIMEZONE_OFFSET,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
} from './resourceTypesOperations';
import { createRuleOp, resetRulesState } from './rulesOperations';

function createPaidResourceType(
	payment: PaymentPolicy,
	confirmation: CreateResourceTypeRequest['flowConfig']['confirmation'] = 'instant',
) {
	const typeResult = createResourceTypeOp({
		key: `payment-lifecycle-${payment.mode}-${confirmation}`,
		label: 'Payment lifecycle test type',
		flowConfig: {
			confirmation,
			checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
			cancellation: { allowedUntilMinutesBefore: 60 },
			payment,
		},
		availabilityConfig: { slotMinutes: 60 },
	});
	const resourceType = typeResult.body as { id: string };
	const resourceResult = createResourceOp({
		resourceTypeId: resourceType.id,
		siteId: DEMO_SITE_ID,
		label: 'Payment lifecycle test resource',
	});
	return {
		resourceTypeId: resourceType.id,
		resourceId: (resourceResult.body as { id: string }).id,
	};
}

function samplePolicy(overrides: Partial<PaymentPolicy> = {}): PaymentPolicy {
	return {
		mode: 'upfront',
		amountMinor: 50000,
		per: 'booking',
		holdMinutes: 15,
		refundRules: [],
		...overrides,
	};
}

beforeEach(() => {
	resetResourceTypesState();
	resetRulesState();
	resetBookingsState();
	resetPaymentsState();
});

describe('getPaymentOp', () => {
	it('404s for a payment that does not exist', () => {
		const result = getPaymentOp('missing');
		expect(result.status).toBe(404);
		expect((result.body as { code: string }).code).toBe('NOT_FOUND');
	});

	it('returns a payment that exists', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy());
		const result = getPaymentOp(payment.id);
		expect(result.status).toBe(200);
		expect((result.body as Payment).id).toBe(payment.id);
	});
});

describe('markPaymentPaidOp', () => {
	it('moves a PENDING payment to PAID', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy());
		const result = markPaymentPaidOp(payment.id, {});
		expect(result.status).toBe(200);
		expect((result.body as Payment).status).toBe('paid');
	});

	it('404s for a payment that does not exist', () => {
		expect(markPaymentPaidOp('missing', {}).status).toBe(404);
	});

	it('409s with INVALID_TRANSITION when the payment is already PAID', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy());
		markPaymentPaidOp(payment.id, {});
		const result = markPaymentPaidOp(payment.id, {});
		expect(result.status).toBe(409);
		expect((result.body as { code: string }).code).toBe('INVALID_TRANSITION');
	});
});

describe('markRefundSucceededOp', () => {
	it('a full refund moves the refund to SUCCEEDED and the payment to REFUNDED', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy({ amountMinor: 50000 }));
		const refund = createRefundForPayment(payment.id, 50000);

		const result = markRefundSucceededOp(refund.id, {});
		expect(result.status).toBe(200);
		expect((result.body as Refund).status).toBe('succeeded');

		const updatedPayment = getPaymentOp(payment.id).body as Payment;
		expect(updatedPayment.status).toBe('refunded');
		expect(updatedPayment.refundedAmountMinor).toBe(50000);
	});

	it('a partial refund leaves the payment REFUND_PENDING', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy({ amountMinor: 50000 }));
		const refund = createRefundForPayment(payment.id, 20000);

		markRefundSucceededOp(refund.id, {});

		const updatedPayment = getPaymentOp(payment.id).body as Payment;
		expect(updatedPayment.status).toBe('refund_pending');
		expect(updatedPayment.refundedAmountMinor).toBe(20000);
	});

	it('accumulates refundedAmountMinor across two partial refunds until the payment is REFUNDED', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy({ amountMinor: 50000 }));
		const firstRefund = createRefundForPayment(payment.id, 20000);
		const secondRefund = createRefundForPayment(payment.id, 30000);

		markRefundSucceededOp(firstRefund.id, {});
		expect((getPaymentOp(payment.id).body as Payment).status).toBe('refund_pending');

		markRefundSucceededOp(secondRefund.id, {});
		const updatedPayment = getPaymentOp(payment.id).body as Payment;
		expect(updatedPayment.status).toBe('refunded');
		expect(updatedPayment.refundedAmountMinor).toBe(50000);
	});

	it('404s for a refund that does not exist', () => {
		expect(markRefundSucceededOp('missing', {}).status).toBe(404);
	});

	it('409s with INVALID_TRANSITION when the refund has already succeeded', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy());
		const refund = createRefundForPayment(payment.id, 10000);
		markRefundSucceededOp(refund.id, {});

		const result = markRefundSucceededOp(refund.id, {});
		expect(result.status).toBe(409);
		expect((result.body as { code: string }).code).toBe('INVALID_TRANSITION');
	});
});

describe('listPaymentsNeedingReconciliationOp', () => {
	it('lists only PENDING payments whose hold has already expired', () => {
		// Expired hold: a mock stand-in for "a gateway message that didn't
		// resolve automatically" (see listPaymentsNeedingReconciliationOp's
		// own comment).
		const expired = createPaymentForBooking('booking-1', samplePolicy({ holdMinutes: -10 }));
		createPaymentForBooking('booking-2', samplePolicy({ holdMinutes: 15 })); // hold still open

		const result = listPaymentsNeedingReconciliationOp({});
		expect(result.body.data.map((payment) => payment.id)).toEqual([expired.id]);
	});

	it('excludes a PAID payment even if its old hold would otherwise look expired', () => {
		const payment = createPaymentForBooking('booking-1', samplePolicy({ holdMinutes: -10 }));
		markPaymentPaidOp(payment.id, {});

		expect(listPaymentsNeedingReconciliationOp({}).body.data).toHaveLength(0);
	});
});

describe('receivePaymentWebhookOp', () => {
	it('accepts any body shape and acknowledges with 200', () => {
		const result = receivePaymentWebhookOp('stripe', 'tenant-1', { anything: 'goes', nested: [1] });
		expect(result.status).toBe(200);
	});
});

describe('booking creation wiring (bookingsOperations.ts createBookingOp)', () => {
	it('creates a PENDING payment and sets paymentId for a resource type with a payment policy (the seeded sports court)', () => {
		const result = createBookingOp(
			{
				resourceId: COURT_1_ID,
				start: '2026-12-22T09:00:00+07:00',
				end: '2026-12-22T10:00:00+07:00',
			},
			'payments-wiring-paid-key',
		);
		expect(result.status).toBe(201);

		const booking = result.body as Booking;
		expect(booking.paymentId).toBeTruthy();

		const payment = getPaymentOp(booking.paymentId as string).body as Payment;
		expect(payment.status).toBe('pending');
		expect(payment.amountMinor).toBe(50000);
		expect(payment.bookingId).toBe(booking.id);
		const holdMs =
			new Date(payment.expiresAt as string).getTime() - new Date(payment.createdAt).getTime();
		expect(holdMs).toBeGreaterThanOrEqual(60_000);
		expect(holdMs).toBeLessThan(60_100);
	});

	it('does not create a payment for a resource type with no payment policy (unchanged from today)', () => {
		const result = createBookingOp(
			{
				resourceId: PHONE_BOOTH_1_ID,
				start: '2026-12-22T09:00:00+07:00',
				end: '2026-12-22T09:15:00+07:00',
			},
			'payments-wiring-free-key',
		);
		expect(result.status).toBe(201);

		const booking = result.body as Booking;
		expect(booking.paymentId).toBeUndefined();
	});
});

describe('require_payment rule — conditional payment gate', () => {
	it('turns on payment for a normally free resource and resumes to confirmed once paid', () => {
		const { resourceId } = createPaidResourceType({
			mode: 'none',
			amountMinor: 25000,
			holdMinutes: 1,
		});
		const rule = createRuleOp({
			label: 'This resource requires payment',
			scope: { resourceId },
			consequence: 'require_payment',
			priority: 10,
		});
		expect(rule.status).toBe(201);

		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'require-payment-free-default',
		).body as Booking;
		expect(created.status).toBe('awaiting_payment');
		expect(created.paymentId).toBeTruthy();
		const payment = getPaymentOp(created.paymentId as string).body as Payment;
		expect(payment).toMatchObject({ amountMinor: 25000, status: 'pending' });

		markPaymentPaidOp(payment.id, {});
		onPaymentPaid(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
	});

	it('does not override the timing of a payment policy that already requires payment', () => {
		expect(
			createRuleOp({
				label: 'Court requires payment',
				scope: { resourceId: COURT_1_ID },
				consequence: 'require_payment',
				priority: 10,
			}).status,
		).toBe(201);

		const created = createBookingOp(
			{
				resourceId: COURT_1_ID,
				start: '2026-12-24T09:00:00+07:00',
				end: '2026-12-24T10:00:00+07:00',
			},
			'require-payment-existing-policy',
		).body as Booking;
		expect(created.status).toBe('confirmed');
		expect(created.paymentId).toBeTruthy();
	});
});

describe('mode: "confirm" — awaiting_payment gate (docs/domain/booking.md move table)', () => {
	it('creates the booking as awaiting_payment, not confirmed, with no approval configured', () => {
		const { resourceId } = createPaidResourceType({ mode: 'confirm', amountMinor: 40000 });
		const result = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'confirm-mode-no-approval',
		);
		const booking = result.body as Booking;
		expect(booking.status).toBe('awaiting_payment');
		expect(booking.paymentId).toBeTruthy();
		expect((getPaymentOp(booking.paymentId as string).body as Payment).status).toBe('pending');
	});

	it('moves straight to confirmed once paid, when no approval is required', () => {
		const { resourceId } = createPaidResourceType({ mode: 'confirm', amountMinor: 40000 });
		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'confirm-mode-paid-no-approval',
		).body as Booking;

		markPaymentPaidOp(created.paymentId as string, {});
		onPaymentPaid(created.id);

		expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
	});

	it('moves to pending_approval once paid, when approval is also required — payment gates before approval', () => {
		const { resourceId } = createPaidResourceType(
			{ mode: 'confirm', amountMinor: 40000 },
			'approval',
		);
		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'confirm-mode-with-approval',
		).body as Booking;

		// Payment is required before approval is even checked, per the move table.
		expect(created.status).toBe('awaiting_payment');

		markPaymentPaidOp(created.paymentId as string, {});
		onPaymentPaid(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('pending_approval');

		approveOp(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
	});

	it('onPaymentPaid no-ops for a booking that is not awaiting_payment (e.g. an upfront payment, never a gate)', () => {
		const result = createBookingOp(
			{
				resourceId: COURT_1_ID,
				start: '2026-12-23T09:00:00+07:00',
				end: '2026-12-23T10:00:00+07:00',
			},
			'upfront-onpaymentpaid-noop',
		);
		const booking = result.body as Booking;
		expect(booking.status).toBe('confirmed'); // sports court is mode: "upfront", never gated

		markPaymentPaidOp(booking.paymentId as string, {});
		onPaymentPaid(booking.id); // should be a no-op, not throw or change anything
		expect((getBookingOp(booking.id).body as Booking).status).toBe('confirmed');
	});
});

describe('mode: "complete" — charge on completion (docs/domain/booking.md move table)', () => {
	it('creates the booking confirmed with a pending payment, then captures it on completion', () => {
		const { resourceId } = createPaidResourceType({ mode: 'complete', amountMinor: 30000 });
		const nowMs = Date.now();
		const created = createBookingOp(
			{
				resourceId,
				start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
				end: isoStringAtOffset(nowMs + 10 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			},
			'complete-mode-key',
		).body as Booking;

		// Not gated — complete mode only charges later, on completion.
		expect(created.status).toBe('confirmed');
		expect((getPaymentOp(created.paymentId as string).body as Payment).status).toBe('pending');

		checkInOp(created.id);
		completeOp(created.id);

		expect((getPaymentOp(created.paymentId as string).body as Payment).status).toBe('paid');
		expect((getBookingOp(created.id).body as Booking).status).toBe('completed');
	});
});

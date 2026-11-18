import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	Booking,
	CreateResourceTypeRequest,
	Payment,
	PaymentPolicy,
	Refund,
	Rule,
} from '../generated/models';
import { isoStringAtOffset } from '../timezone';
import {
	approveOp,
	cancelOp,
	checkInOp,
	completeOp,
	createBookingOp,
	getBookingOp,
	onPaymentPaid,
	rejectOp,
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
	findResourceType,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	updateResourceTypeOp,
} from './resourceTypesOperations';
import { createRuleOp, resetRulesState, updateRuleOp } from './rulesOperations';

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

afterEach(() => vi.useRealTimers());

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
		expect(created.status).toBe('awaiting_payment');
		expect(created.paymentId).toBeTruthy();
	});
});

describe('payment timing lifecycle', () => {
	it.each([
		['upfront', 'instant', 'awaiting_payment'],
		['upfront', 'approval', 'awaiting_payment'],
		['confirm', 'instant', 'awaiting_payment'],
		['confirm', 'approval', 'pending_approval'],
		['complete', 'instant', 'confirmed'],
		['complete', 'approval', 'pending_approval'],
		['none', 'instant', 'confirmed'],
		['none', 'approval', 'pending_approval'],
	] as const)(
		'%s with %s confirmation follows the payment/approval order',
		(mode, confirmation, initialStatus) => {
			const { resourceId } = createPaidResourceType(samplePolicy({ mode }), confirmation);
			const request = {
				resourceId,
				start: '2026-12-22T09:00:00+07:00',
				end: '2026-12-22T10:00:00+07:00',
			};
			const result = createBookingOp(request, 'timing-matrix');
			expect(result.status).toBe(201);
			const created = result.body as Booking;
			expect(created.status).toBe(initialStatus);
			expect(createBookingOp(request, 'timing-matrix').body).toEqual(created);
			expect(createBookingOp(request, 'competing-booking').status).toBe(409);
			let booking = created;
			const expectedHistory: Booking['status'][] = [initialStatus];

			if (mode === 'none' || (mode === 'confirm' && confirmation === 'approval')) {
				expect(booking.paymentId).toBeUndefined();
			} else {
				const payment = getPaymentOp(booking.paymentId as string).body as Payment;
				expect(payment.status).toBe('pending');
				if (mode === 'complete') expect(payment.expiresAt).toBeUndefined();
				else expect(payment.expiresAt).toBeDefined();
			}
			// Advance through the two optional gates in the order selected by policy.
			while (booking.status === 'awaiting_payment' || booking.status === 'pending_approval') {
				if (booking.status === 'awaiting_payment') {
					expect(approveOp(booking.id).status).toBe(409);
					expect(checkInOp(booking.id).status).toBe(409);
					onPaymentPaid(booking.id); // A callback alone cannot bypass an unpaid payment.
					expect((getBookingOp(booking.id).body as Booking).status).toBe('awaiting_payment');
					expect(markPaymentPaidOp(booking.paymentId as string, {}).status).toBe(200);
					onPaymentPaid(booking.id);
					expectedHistory.push(
						mode === 'upfront' && confirmation === 'approval' ? 'pending_approval' : 'confirmed',
					);
				} else {
					expect(approveOp(booking.id).status).toBe(200);
					expectedHistory.push(mode === 'confirm' ? 'awaiting_payment' : 'confirmed');
				}
				booking = getBookingOp(booking.id).body as Booking;
				expect(booking.status).toBe(expectedHistory.at(-1));
				expect(expectedHistory.length).toBeLessThanOrEqual(3);
			}
			expect(booking.status).toBe('confirmed');
			expect(booking.history.map((entry) => entry.toStatus)).toEqual(expectedHistory);
			onPaymentPaid(booking.id);
			expect(getBookingOp(booking.id).body).toEqual(booking); // Duplicate callbacks do not add history.
		},
	);

	it('starts the after-approval hold at approval time and keeps the original policy', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-21T09:00:00+07:00'));
		const { resourceId, resourceTypeId } = createPaidResourceType(
			samplePolicy({ mode: 'confirm' }),
			'approval',
		);
		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'approval-hold',
		).body as Booking;
		const type = findResourceType(resourceTypeId);
		if (!type) throw new Error('Expected the created resource type.');
		expect(
			updateResourceTypeOp(type.id, {
				baseVersion: type.version,
				availabilityConfig: type.availabilityConfig,
				flowConfig: {
					...type.flowConfig,
					payment: samplePolicy({ mode: 'none', amountMinor: 90000 }),
				},
			}).status,
		).toBe(200);
		vi.advanceTimersByTime(60 * 60_000);
		const approved = approveOp(created.id).body as Booking;
		expect(approved.status).toBe('awaiting_payment');
		const payment = getPaymentOp(approved.paymentId as string).body as Payment;
		expect(payment.amountMinor).toBe(50000);
		expect(new Date(payment.expiresAt as string).getTime()).toBe(Date.now() + 15 * 60_000);
		expect(approveOp(created.id).status).toBe(409);
		markPaymentPaidOp(payment.id, {});
		onPaymentPaid(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
	});

	it.each(['upfront', 'confirm'] as const)(
		'keeps rule-required approval for %s even if the rule is disabled later',
		(mode) => {
			const { resourceId } = createPaidResourceType(samplePolicy({ mode }));
			const rule = createRuleOp({
				label: 'Review required',
				scope: { resourceId },
				consequence: 'require_approval',
				priority: 10,
			}).body as Rule;
			const created = createBookingOp(
				{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
				'saved-review',
			).body as Booking;
			expect(
				updateRuleOp(rule.id, { ...rule, baseVersion: rule.version, enabled: false }).status,
			).toBe(200);
			if (mode === 'upfront') {
				markPaymentPaidOp(created.paymentId as string, {});
				onPaymentPaid(created.id);
			}
			expect((getBookingOp(created.id).body as Booking).status).toBe('pending_approval');
			const approved = approveOp(created.id).body as Booking;
			if (mode === 'confirm') {
				markPaymentPaidOp(approved.paymentId as string, {});
				onPaymentPaid(created.id);
			}
			expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
		},
	);

	it('does not add a newly published approval rule to an unpaid booking', () => {
		const { resourceId } = createPaidResourceType(samplePolicy());
		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'new-review',
		).body as Booking;
		createRuleOp({
			label: 'Review required',
			scope: { resourceId },
			consequence: 'require_approval',
			priority: 10,
		});
		markPaymentPaidOp(created.paymentId as string, {});
		onPaymentPaid(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('confirmed');
	});

	it('does not request payment when an after-approval booking is rejected', () => {
		const { resourceId } = createPaidResourceType(samplePolicy({ mode: 'confirm' }), 'approval');
		const created = createBookingOp(
			{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
			'reject-before-charge',
		).body as Booking;
		const rejected = rejectOp(created.id, { reason: 'Unavailable' }).body as Booking;
		expect(rejected.status).toBe('rejected');
		expect(rejected.paymentId).toBeUndefined();
		expect(approveOp(created.id).status).toBe(409);
	});

	it('does not revive a cancelled booking when a payment arrives later', () => {
		const { resourceId } = createPaidResourceType(samplePolicy());
		const created = createBookingOp(
			{ resourceId, start: '2099-12-22T09:00:00+07:00', end: '2099-12-22T10:00:00+07:00' },
			'cancel-before-payment',
		).body as Booking;
		expect(cancelOp(created.id).status).toBe(200);
		markPaymentPaidOp(created.paymentId as string, {});
		onPaymentPaid(created.id);
		expect((getBookingOp(created.id).body as Booking).status).toBe('cancelled');
	});

	it.each(['none', 'upfront', 'confirm', 'complete'] as const)(
		'a payment rule adds a gate for %s without charging twice',
		(mode) => {
			const { resourceId } = createPaidResourceType(samplePolicy({ mode }), 'approval');
			createRuleOp({
				label: 'Payment required',
				scope: { resourceId },
				consequence: 'require_payment',
				priority: 10,
			});
			const created = createBookingOp(
				{ resourceId, start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T10:00:00+07:00' },
				'payment-rule',
			).body as Booking;
			expect(created.status).toBe('awaiting_payment');
			markPaymentPaidOp(created.paymentId as string, {});
			onPaymentPaid(created.id);
			expect((getBookingOp(created.id).body as Booking).status).toBe('pending_approval');
			const approved = approveOp(created.id).body as Booking;
			expect(approved.status).toBe('confirmed');
			expect(approved.paymentId).toBe(created.paymentId);
		},
	);
});

describe('mode: "complete" — payment required before completion', () => {
	it.each(['missing', 'refunded'] as const)(
		'does not complete when the payment is %s',
		(paymentState) => {
			const { resourceId } = createPaidResourceType(samplePolicy({ mode: 'complete' }));
			const nowMs = Date.now();
			const created = createBookingOp(
				{
					resourceId,
					start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
					end: isoStringAtOffset(nowMs + 10 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
				},
				'unresolved-completion',
			).body as Booking;
			const checkedIn = checkInOp(created.id);
			expect(checkedIn.status).toBe(200);
			if (paymentState === 'missing') {
				resetPaymentsState();
			} else {
				markPaymentPaidOp(created.paymentId as string, {});
				const refund = createRefundForPayment(created.paymentId as string, 50000);
				markRefundSucceededOp(refund.id, {});
			}
			expect(completeOp(created.id).status).toBe(409);
			expect(getBookingOp(created.id).body).toEqual(checkedIn.body);
		},
	);

	it.each(['instant', 'approval'] as const)(
		'requires payment before completion with %s confirmation using the saved policy',
		(confirmation) => {
			const { resourceId, resourceTypeId } = createPaidResourceType(
				{
					mode: 'complete',
					amountMinor: 30000,
				},
				confirmation,
			);
			const nowMs = Date.now();
			const created = createBookingOp(
				{
					resourceId,
					start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
					end: isoStringAtOffset(nowMs + 10 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
				},
				'complete-mode-key',
			).body as Booking;

			// Confirmation and check-in are allowed before payment; completion is gated.
			expect(created.status).toBe(confirmation === 'approval' ? 'pending_approval' : 'confirmed');
			expect((getPaymentOp(created.paymentId as string).body as Payment).status).toBe('pending');
			expect((getPaymentOp(created.paymentId as string).body as Payment).expiresAt).toBeUndefined();
			if (confirmation === 'approval') expect(approveOp(created.id).status).toBe(200);

			const type = findResourceType(resourceTypeId);
			if (!type) throw new Error('Expected the created resource type.');
			updateResourceTypeOp(type.id, {
				baseVersion: type.version,
				availabilityConfig: type.availabilityConfig,
				flowConfig: { ...type.flowConfig, payment: { mode: 'none' } },
			});
			const checkedIn = checkInOp(created.id);
			expect(checkedIn.status).toBe(200);
			const pendingPayment = getPaymentOp(created.paymentId as string).body;
			const denied = completeOp(created.id);
			expect(denied.status).toBe(409);
			expect(denied.body).toMatchObject({
				code: 'INVALID_TRANSITION',
				detail: 'Payment must be received before this booking can be completed.',
			});
			expect(getBookingOp(created.id).body).toEqual(checkedIn.body);
			expect(getPaymentOp(created.paymentId as string).body).toEqual(pendingPayment);

			expect(markPaymentPaidOp(created.paymentId as string, {}).status).toBe(200);
			onPaymentPaid(created.id);
			expect(getBookingOp(created.id).body).toEqual(checkedIn.body);
			const receivedPayment = getPaymentOp(created.paymentId as string).body;
			expect(completeOp(created.id).status).toBe(200);
			expect(getPaymentOp(created.paymentId as string).body).toEqual(receivedPayment);
			expect(completeOp(created.id).status).toBe(409);

			expect((getPaymentOp(created.paymentId as string).body as Payment).status).toBe('paid');
			expect((getBookingOp(created.id).body as Booking).status).toBe('completed');
		},
	);
});

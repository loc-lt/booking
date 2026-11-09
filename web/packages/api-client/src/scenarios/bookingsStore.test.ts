import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookingsScenarioHandlers, resetBookingsScenario } from './bookingsStore';
import { resetResourceTypesScenario, resourceTypesScenarioHandlers } from './resourceTypesStore';
import { resetRulesScenario, rulesScenarioHandlers } from './rulesStore';

const MEETING_ROOM_A_ID = '0193f4c4-3e7f-7a7c-ab6e-5d3f0a9b8c7d';
const SEEDED_BOOKING_ID = '0193f4c6-5a91-7c9e-cd80-7f5b2c1d0e9f';
const SEEDED_PENDING_BOOKING_ID = '0193f4c7-6ba2-7dae-de91-805c3d2e1f0a';
const NO_EARLY_BOOKINGS_RULE_ID = '0193f4c8-6bb2-7dbe-9e80-8a6c3d2e1f0a';
// 60-minute slots, 15-minute buffer (resourceTypesOperations.ts's seed data).
const CONFERENCE_ROOM_1_ID = '0193f4c3-4e5f-7d6a-9b7f-8f6b3c2d1e0a';

const server = setupServer(
	...bookingsScenarioHandlers,
	...resourceTypesScenarioHandlers,
	...rulesScenarioHandlers,
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => {
	resetBookingsScenario();
	resetResourceTypesScenario();
	resetRulesScenario();
});

describe('bookingsScenarioHandlers', () => {
	it('409s with SLOT_TAKEN when the resource is already booked for that time', async () => {
		const response = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-slot-taken' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T09:00:00+07:00',
				end: '2026-12-15T09:30:00+07:00',
			}),
		});

		expect(response.status).toBe(409);
		const body = await response.json();
		expect(body.code).toBe('SLOT_TAKEN');
	});

	it("409s with SLOT_TAKEN when a booking starts inside the resource type's required buffer after the previous one ends", async () => {
		const firstBooking = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-buffer-first' },
			body: JSON.stringify({
				resourceId: CONFERENCE_ROOM_1_ID,
				start: '2026-12-16T10:00:00+07:00',
				end: '2026-12-16T11:00:00+07:00',
			}),
		});
		expect(firstBooking.status).toBe(201);

		// Back-to-back, zero gap — the type's 15-minute buffer should block this.
		const backToBack = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Idempotency-Key': 'test-buffer-back-to-back',
			},
			body: JSON.stringify({
				resourceId: CONFERENCE_ROOM_1_ID,
				start: '2026-12-16T11:00:00+07:00',
				end: '2026-12-16T12:00:00+07:00',
			}),
		});
		expect(backToBack.status).toBe(409);
		expect((await backToBack.json()).code).toBe('SLOT_TAKEN');

		// Exactly at the buffer boundary — should be free.
		const afterBuffer = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-buffer-after' },
			body: JSON.stringify({
				resourceId: CONFERENCE_ROOM_1_ID,
				start: '2026-12-16T11:15:00+07:00',
				end: '2026-12-16T12:15:00+07:00',
			}),
		});
		expect(afterBuffer.status).toBe(201);
	});

	it('409s with SLOT_TAKEN and names the blackout when booking a resource type on a blacked-out date', async () => {
		// availabilityExceptionsOperations.ts seeds a block exception on Meeting Room A for Christmas Day.
		const response = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-blackout' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-25T10:00:00+07:00',
				end: '2026-12-25T10:30:00+07:00',
			}),
		});

		expect(response.status).toBe(409);
		const body = await response.json();
		expect(body.code).toBe('SLOT_TAKEN');
		expect(body.detail).toContain('Christmas Day');
	});

	it('search availability reports the blackout and zero free resources on a blacked-out date, but not on an ordinary one', async () => {
		const blackedOut = await fetch(
			'http://localhost/availability?resourceTypeId=0193f4c4-2d6e-7f6b-ba5d-4c2e9f8a7b6c&resourceId=' +
				`${MEETING_ROOM_A_ID}&date=2026-12-25`,
		);
		const blackedOutBody = await blackedOut.json();
		expect(blackedOutBody.closedReason).toBe('Christmas Day');
		expect(
			blackedOutBody.slots.every(
				(slot: { resourceIds: string[] }) => slot.resourceIds.length === 0,
			),
		).toBe(true);

		const ordinaryDay = await fetch(
			'http://localhost/availability?resourceTypeId=0193f4c4-2d6e-7f6b-ba5d-4c2e9f8a7b6c&resourceId=' +
				`${MEETING_ROOM_A_ID}&date=2026-12-16`,
		);
		const ordinaryDayBody = await ordinaryDay.json();
		expect(ordinaryDayBody.closedReason).toBeUndefined();
		expect(
			ordinaryDayBody.slots.some((slot: { resourceIds: string[] }) => slot.resourceIds.length > 0),
		).toBe(true);
	});

	it('422s with BOOKING_DENIED and reasons when a rule blocks the request', async () => {
		const response = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-booking-denied' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T07:00:00+07:00',
				end: '2026-12-15T07:30:00+07:00',
			}),
		});

		expect(response.status).toBe(422);
		const body = await response.json();
		expect(body.code).toBe('BOOKING_DENIED');
		expect(body.reasons).toEqual([
			{ ruleId: NO_EARLY_BOOKINGS_RULE_ID, message: 'No early bookings' },
		]);
	});

	it('creates a confirmed booking for a free slot', async () => {
		const response = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-confirmed' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T10:00:00+07:00',
				end: '2026-12-15T10:30:00+07:00',
			}),
		});

		expect(response.status).toBe(201);
		const body = await response.json();
		expect(body.status).toBe('confirmed');
		expect(body.history).toHaveLength(1);
	});

	it('replays the original booking when the same Idempotency-Key is sent with the same body, flagged on the response', async () => {
		const requestInit: RequestInit = {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-replay' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T11:00:00+07:00',
				end: '2026-12-15T11:30:00+07:00',
			}),
		};

		const first = await fetch('http://localhost/bookings', requestInit);
		expect(first.status).toBe(201);
		const firstBody = await first.json();
		expect(first.headers.get('Idempotent-Replayed')).toBeNull();

		const replay = await fetch('http://localhost/bookings', requestInit);
		expect(replay.status).toBe(201);
		expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
		const replayBody = await replay.json();
		expect(replayBody).toEqual(firstBody);
	});

	it('422s with VALIDATION_FAILED when the same Idempotency-Key is reused with a different body', async () => {
		const key = 'test-conflict';
		const first = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T12:00:00+07:00',
				end: '2026-12-15T12:30:00+07:00',
			}),
		});
		expect(first.status).toBe(201);

		const conflict = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T13:00:00+07:00',
				end: '2026-12-15T13:30:00+07:00',
			}),
		});
		expect(conflict.status).toBe(422);
		expect((await conflict.json()).code).toBe('VALIDATION_FAILED');
	});

	it('422s with VALIDATION_FAILED when Idempotency-Key is missing', async () => {
		const response = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				resourceId: MEETING_ROOM_A_ID,
				start: '2026-12-15T13:30:00+07:00',
				end: '2026-12-15T14:00:00+07:00',
			}),
		});

		expect(response.status).toBe(422);
		expect((await response.json()).code).toBe('VALIDATION_FAILED');
	});

	it('409s with INVALID_TRANSITION when checking in a booking that is not confirmed', async () => {
		await fetch(`http://localhost/bookings/${SEEDED_BOOKING_ID}/check-in`, { method: 'POST' });
		const response = await fetch(`http://localhost/bookings/${SEEDED_BOOKING_ID}/check-in`, {
			method: 'POST',
		});

		expect(response.status).toBe(409);
		const body = await response.json();
		expect(body.code).toBe('INVALID_TRANSITION');
	});

	it('moves a booking to checked_in and records the transition in history', async () => {
		// The seeded booking's check-in window is ±15 minutes around its fixed
		// demo start time — pin the clock inside it rather than relying on
		// whenever this suite happens to run in real time.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-15T09:05:00+07:00'));

		try {
			const response = await fetch(`http://localhost/bookings/${SEEDED_BOOKING_ID}/check-in`, {
				method: 'POST',
			});

			expect(response.status).toBe(200);
			const body = await response.json();
			expect(body.status).toBe('checked_in');
			expect(body.history.at(-1)).toMatchObject({
				fromStatus: 'confirmed',
				toStatus: 'checked_in',
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it('409s with INVALID_TRANSITION when checking in a booking outside its check-in window', async () => {
		// Real wall-clock time is nowhere near the seeded booking's fixed demo
		// date, so its check-in window is never open.
		const response = await fetch(`http://localhost/bookings/${SEEDED_BOOKING_ID}/check-in`, {
			method: 'POST',
		});

		expect(response.status).toBe(409);
		const body = await response.json();
		expect(body.code).toBe('INVALID_TRANSITION');
	});

	it('creates a pending_approval booking for a resource whose type requires approval', async () => {
		const typeResponse = await fetch('http://localhost/resource-types', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				key: 'approval_room',
				label: 'Approval room',
				fields: [],
				flowConfig: {
					confirmation: 'approval',
					checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
					cancellation: { allowedUntilMinutesBefore: 60 },
				},
				availabilityConfig: { slotMinutes: 30 },
			}),
		});
		const resourceType = await typeResponse.json();

		const resourceResponse = await fetch('http://localhost/resources', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				resourceTypeId: resourceType.id,
				siteId: '0193f4c2-8b4c-7d4f-9f3b-2a0c7d6e5f4b',
				label: 'Approval Room 1',
			}),
		});
		const resource = await resourceResponse.json();

		const bookingResponse = await fetch('http://localhost/bookings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'test-pending-approval' },
			body: JSON.stringify({
				resourceId: resource.id,
				start: '2026-12-15T10:00:00+07:00',
				end: '2026-12-15T10:30:00+07:00',
			}),
		});

		expect(bookingResponse.status).toBe(201);
		const body = await bookingResponse.json();
		expect(body.status).toBe('pending_approval');
		expect(body.appliedConfig.confirmation).toBe('approval');
		expect(body.history).toEqual([expect.objectContaining({ toStatus: 'pending_approval' })]);
	});

	it('rejects a pending booking and records the reason in its history, to show the member', async () => {
		const response = await fetch(`http://localhost/bookings/${SEEDED_PENDING_BOOKING_ID}/reject`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ reason: 'Room needed for an all-hands that day' }),
		});

		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.status).toBe('rejected');
		expect(body.history.at(-1)).toMatchObject({
			fromStatus: 'pending_approval',
			toStatus: 'rejected',
			reason: 'Room needed for an all-hands that day',
		});
	});

	it('404s when acting on a booking that does not exist', async () => {
		const response = await fetch(
			'http://localhost/bookings/00000000-0000-7000-8000-000000000000/cancel',
			{
				method: 'POST',
			},
		);

		expect(response.status).toBe(404);
		const body = await response.json();
		expect(body.code).toBe('NOT_FOUND');
	});
});

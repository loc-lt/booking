import type {
	Actor,
	AppliedConfig,
	Booking,
	BookingHistoryEntry,
	CreateBookingRequest,
	RejectBookingRequest,
	RuleImpactRequest,
	RuleImpactResult,
	RuleReason,
} from '../generated/models';
import {
	COURT_1_ID,
	DEMO_SITE_ID,
	DEMO_SITE_TIMEZONE_OFFSET,
	findResource,
	findResourceType,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	type OperationResult,
	PHONE_BOOTH_1_ID,
	PHONE_BOOTH_TYPE_ID,
	SPORTS_COURT_TYPE_ID,
} from './resourceTypesOperations';
import {
	bookingToEvalContext,
	conditionMatches,
	evaluateBooking,
	scopeMatches,
} from './rulesOperations';

/**
 * Transport-agnostic availability/booking operations: the same demo "backend"
 * logic used by the in-browser MSW scenario (bookingsStore.ts, for solo dev
 * and tests) and by the shared mock server (mock-server/, so console and
 * member see each other's data). Kept framework-free so both can call it.
 */

const MEMBER_ID = '0193f4c5-4f80-7b8d-bc7f-6e4a1b0c9d8e';

/**
 * The demo has one seeded member and no membership/group management screen
 * yet, so every booking is evaluated as made by a "guest" — enough for rules
 * scoped to that group (e.g. docs/examples/rule.json's "guests max 2h") to
 * actually fire against the one member the demo can book as.
 */
const DEMO_MEMBER_GROUPS = ['guest'];

const SEEDED_APPLIED_CONFIG: AppliedConfig = {
	flowConfigVersion: 1,
	ruleSetVersion: 1,
	confirmation: 'instant',
	checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
	cancellation: { allowedUntilMinutesBefore: 60 },
};

const SEEDED_APPROVAL_CONFIG: AppliedConfig = {
	...SEEDED_APPLIED_CONFIG,
	confirmation: 'approval',
};

/** Formats the instant `ms` as an ISO string written in `offset` (e.g. "+07:00") — the wall-clock digits are shifted to that offset first, not just relabelled, so the string still names the same real instant. Needed because `Date`'s own `toISOString()` only ever writes "Z"/UTC. */
function isoStringAtOffset(ms: number, offset: string): string {
	const sign = offset.startsWith('-') ? -1 : 1;
	const [offsetHours = 0, offsetMinutes = 0] = offset.slice(1).split(':').map(Number);
	const shifted = new Date(ms + sign * (offsetHours * 60 + offsetMinutes) * 60_000);
	const pad = (n: number) => String(n).padStart(2, '0');
	return (
		`${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
		`T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${offset}`
	);
}

function seedBookings(): Booking[] {
	const createdAt = `2026-12-15T08:00:00${DEMO_SITE_TIMEZONE_OFFSET}`;
	const nowMs = Date.now();
	return [
		{
			id: '0193f4c6-5a91-7c9e-cd80-7f5b2c1d0e9f',
			resourceId: MEETING_ROOM_A_ID,
			resourceTypeId: MEETING_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			memberId: MEMBER_ID,
			start: `2026-12-15T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			end: `2026-12-15T09:30:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			status: 'confirmed',
			customFieldValues: {},
			appliedConfig: SEEDED_APPLIED_CONFIG,
			history: [
				{
					toStatus: 'confirmed',
					occurredAt: createdAt,
					actor: { type: 'user', id: MEMBER_ID },
				},
			],
			createdAt,
			updatedAt: createdAt,
		},
		{
			id: '0193f4c7-6ba2-7dae-de91-805c3d2e1f0a',
			resourceId: MEETING_ROOM_A_ID,
			resourceTypeId: MEETING_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			memberId: MEMBER_ID,
			start: `2026-12-15T14:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			end: `2026-12-15T16:30:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			status: 'pending_approval',
			customFieldValues: {},
			appliedConfig: SEEDED_APPROVAL_CONFIG,
			history: [
				{
					toStatus: 'pending_approval',
					occurredAt: createdAt,
					actor: { type: 'user', id: MEMBER_ID },
				},
			],
			createdAt,
			updatedAt: createdAt,
		},
		// Dynamic-time seeds, below: computed from `nowMs` at reset time rather
		// than a fixed calendar date, so self-check-in is actually demoable on
		// any rehearsal day — the fixed-date bookings above are ~6 weeks out
		// from "today" during November rehearsals, so their check-in window
		// (opensMinutesBefore/noShowAfterMinutes, both 15) never overlaps real
		// wall-clock time until Dec 15 itself.
		{
			id: '8a4bf29c-4883-4836-8ce8-9126b41a873b',
			resourceId: PHONE_BOOTH_1_ID,
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			memberId: MEMBER_ID,
			// Started 5 minutes ago — comfortably inside the 15-minute check-in
			// window (opensMinutesBefore 15 before start, noShowAfterMinutes 15
			// after) no matter when the rehearsal actually runs.
			start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			end: isoStringAtOffset(nowMs + 10 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			status: 'confirmed',
			customFieldValues: { has_phone_charger: true },
			appliedConfig: SEEDED_APPLIED_CONFIG,
			history: [
				{
					toStatus: 'confirmed',
					occurredAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
					actor: { type: 'user', id: MEMBER_ID },
				},
			],
			createdAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			updatedAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
		},
		{
			id: '06364cc3-eea0-474a-af58-c86c15e8f0cf',
			resourceId: COURT_1_ID,
			resourceTypeId: SPORTS_COURT_TYPE_ID,
			siteId: DEMO_SITE_ID,
			memberId: MEMBER_ID,
			start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			end: isoStringAtOffset(nowMs + 55 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			status: 'confirmed',
			customFieldValues: {},
			appliedConfig: {
				flowConfigVersion: 1,
				ruleSetVersion: 1,
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				cancellation: { allowedUntilMinutesBefore: 120 },
			},
			history: [
				{
					toStatus: 'confirmed',
					occurredAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
					actor: { type: 'user', id: MEMBER_ID },
				},
			],
			createdAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			updatedAt: isoStringAtOffset(nowMs - 20 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
		},
	];
}

let bookings = seedBookings();

/** Restores the seeded bookings. Call between tests. */
export function resetBookingsState(): void {
	bookings = seedBookings();
}

function notFound(detail: string): OperationResult<unknown> {
	return {
		status: 404,
		body: { type: 'about:blank', title: 'Not found', status: 404, code: 'NOT_FOUND', detail },
	};
}

function slotTaken(detail = 'Someone else holds this slot.'): OperationResult<unknown> {
	return {
		status: 409,
		body: {
			type: 'about:blank',
			title: 'Slot taken',
			status: 409,
			code: 'SLOT_TAKEN',
			detail,
		},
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

function bookingDenied(reasons: RuleReason[]): OperationResult<unknown> {
	return {
		status: 422,
		body: {
			type: 'https://errors.bookingcore.dev/booking-denied',
			title: 'Booking not allowed',
			status: 422,
			code: 'BOOKING_DENIED',
			reasons,
		},
	};
}

/** Whether [candidateStart, candidateEnd) overlaps the existing booking's window, expanded by its resource type's required buffer on each side — so back-to-back bookings can be rejected even when their raw times don't technically overlap. */
function overlapsWithBuffer(
	candidateStart: string,
	candidateEnd: string,
	existingStart: string,
	existingEnd: string,
	bufferMinutes: number,
): boolean {
	const bufferMs = bufferMinutes * 60_000;
	const candidateStartMs = new Date(candidateStart).getTime();
	const candidateEndMs = new Date(candidateEnd).getTime();
	const existingStartMs = new Date(existingStart).getTime() - bufferMs;
	const existingEndMs = new Date(existingEnd).getTime() + bufferMs;
	return candidateStartMs < existingEndMs && existingStartMs < candidateEndMs;
}

const ACTIVE_STATUSES = new Set([
	'awaiting_payment',
	'pending_approval',
	'confirmed',
	'checked_in',
]);

/** The blackout's label if the resource type is closed on this calendar date (docs/product.md's "hours, holidays, blackouts, buffers, slot size"), else undefined. Compares plain YYYY-MM-DD strings — a blackout is a whole-day closure, not tied to any site's clock offset. */
function blackoutLabelFor(resourceTypeId: string, isoDateTime: string): string | undefined {
	const date = isoDateTime.slice(0, 10);
	const blackoutDates = findResourceType(resourceTypeId)?.availabilityConfig?.blackoutDates ?? [];
	return blackoutDates.find((blackout) => date >= blackout.startDate && date <= blackout.endDate)
		?.label;
}

function isResourceFree(resourceId: string, start: string, end: string): boolean {
	const resource = findResource(resourceId);
	const resourceTypeId = resource?.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	if (blackoutLabelFor(resourceTypeId, start)) {
		return false;
	}
	const bufferMinutes = findResourceType(resourceTypeId)?.availabilityConfig?.bufferMinutes ?? 0;
	return !bookings.some(
		(booking) =>
			booking.resourceId === resourceId &&
			ACTIVE_STATUSES.has(booking.status) &&
			overlapsWithBuffer(start, end, booking.start, booking.end, bufferMinutes),
	);
}

function transition(
	booking: Booking,
	toStatus: Booking['status'],
	actor: Actor,
	reason?: string,
): Booking {
	const occurredAt = new Date().toISOString();
	const entry: BookingHistoryEntry = {
		fromStatus: booking.status,
		toStatus,
		occurredAt,
		actor,
		reason,
	};
	const updated: Booking = {
		...booking,
		status: toStatus,
		history: [...booking.history, entry],
		updatedAt: occurredAt,
	};
	bookings = bookings.map((existing) => (existing.id === updated.id ? updated : existing));
	return updated;
}

/** How much of the business day search covers, regardless of slot size — a shorter slot just means more of them (docs/domain/booking.md's "slot size" is per resource type, not the window shown). */
const SEARCH_WINDOW_MINUTES = 240;

export function searchAvailabilityOp(query: {
	siteId?: string | null;
	resourceTypeId?: string | null;
	resourceId?: string | null;
	date?: string | null;
}): OperationResult<unknown> {
	const siteId = query.siteId ?? DEMO_SITE_ID;
	const resourceTypeId = query.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	const date = query.date ?? '2026-12-15';
	const resourceIds = query.resourceId ? [query.resourceId] : [MEETING_ROOM_A_ID];

	// The meeting room this demo always seeds isn't itself a real resource
	// type record, so it keeps the original fixed 30-minute grain.
	const slotMinutes = findResourceType(resourceTypeId)?.availabilityConfig?.slotMinutes ?? 30;
	const slotCount = Math.max(1, Math.floor(SEARCH_WINDOW_MINUTES / slotMinutes));
	const slots = Array.from({ length: slotCount }, (_, i) => {
		const hour = 9 + Math.floor((i * slotMinutes) / 60);
		const minute = (i * slotMinutes) % 60;
		const start = `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00${DEMO_SITE_TIMEZONE_OFFSET}`;
		const endMinuteTotal = hour * 60 + minute + slotMinutes;
		const end = `${date}T${String(Math.floor(endMinuteTotal / 60)).padStart(2, '0')}:${String(
			endMinuteTotal % 60,
		).padStart(2, '0')}:00${DEMO_SITE_TIMEZONE_OFFSET}`;
		return {
			start,
			end,
			resourceIds: resourceIds.filter((resourceId) => isResourceFree(resourceId, start, end)),
		};
	});
	const blackoutLabel = blackoutLabelFor(resourceTypeId, date);

	return { status: 200, body: { siteId, resourceTypeId, date, slotMinutes, blackoutLabel, slots } };
}

export function listBookingsOp(query: {
	resourceId?: string | null;
	resourceTypeId?: string | null;
	siteId?: string | null;
	memberId?: string | null;
	status?: string | null;
}): OperationResult<{ data: Booking[]; nextCursor: null }> {
	const filtered = bookings.filter(
		(booking) =>
			(!query.resourceId || booking.resourceId === query.resourceId) &&
			(!query.resourceTypeId || booking.resourceTypeId === query.resourceTypeId) &&
			(!query.siteId || booking.siteId === query.siteId) &&
			(!query.memberId || booking.memberId === query.memberId) &&
			(!query.status || booking.status === query.status),
	);
	return { status: 200, body: { data: filtered, nextCursor: null } };
}

/**
 * Checks a candidate rule's impact: how many real bookings overlapping
 * [from, to] and within the rule's scope would have their condition matched
 * (docs/domain/rules.md's "Planned: impact analysis before publishing").
 * Builds the same rich eval context real bookings run through
 * (`bookingToEvalContext`), so this can never disagree with a real
 * evaluation. Purely a read — never mutates a booking.
 */
export function ruleImpactOp(body: RuleImpactRequest): OperationResult<RuleImpactResult> {
	const fromMs = new Date(body.from).getTime();
	const toMs = new Date(body.to).getTime();

	const contexts = bookings
		.filter((booking) => {
			const startMs = new Date(booking.start).getTime();
			const endMs = new Date(booking.end).getTime();
			return startMs <= toMs && endMs >= fromMs;
		})
		.map((booking) =>
			bookingToEvalContext({
				resourceId: booking.resourceId,
				resourceTypeId: booking.resourceTypeId,
				siteId: booking.siteId,
				start: booking.start,
				end: booking.end,
				memberId: booking.memberId,
				memberGroups: DEMO_MEMBER_GROUPS,
				activeBookingStarts: bookings
					.filter((b) => b.memberId === booking.memberId && ACTIVE_STATUSES.has(b.status))
					.map((b) => b.start),
			}),
		)
		.filter((context) => scopeMatches(body.scope, context.booking));

	const affectedCount = contexts.filter((context) => conditionMatches(body.when, context)).length;

	return {
		status: 200,
		body: { bookingsInRange: contexts.length, affectedCount, decision: body.consequence },
	};
}

export function createBookingOp(body: CreateBookingRequest): OperationResult<unknown> {
	// The demo's always-seeded meeting room isn't itself in resourceTypesOperations'
	// seed data, so fall back to its fixed type/site when the resource isn't found
	// there (e.g. a type created via the console that hasn't added this resource).
	const resource = findResource(body.resourceId);
	const resourceTypeId = resource?.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	const resourceType = findResourceType(resourceTypeId);
	const memberId = body.memberId ?? MEMBER_ID;

	const blackoutLabel = blackoutLabelFor(resourceTypeId, body.start);
	if (blackoutLabel) {
		return slotTaken(`This resource is closed for ${blackoutLabel}.`);
	}
	if (!isResourceFree(body.resourceId, body.start, body.end)) {
		return slotTaken();
	}

	const decision = evaluateBooking(
		bookingToEvalContext({
			resourceId: body.resourceId,
			resourceTypeId,
			siteId: resource?.siteId ?? DEMO_SITE_ID,
			start: body.start,
			end: body.end,
			memberId,
			memberGroups: DEMO_MEMBER_GROUPS,
			activeBookingStarts: bookings
				.filter((booking) => booking.memberId === memberId && ACTIVE_STATUSES.has(booking.status))
				.map((booking) => booking.start),
		}),
	);
	if (decision.reasons.length > 0) {
		return bookingDenied(decision.reasons);
	}

	const appliedConfig: AppliedConfig = resourceType
		? {
				flowConfigVersion: resourceType.version,
				ruleSetVersion: 1,
				...resourceType.flowConfig,
			}
		: SEEDED_APPLIED_CONFIG;
	const status =
		appliedConfig.confirmation === 'approval' || decision.requiresApproval
			? 'pending_approval'
			: 'confirmed';
	const now = new Date().toISOString();
	const created: Booking = {
		id: crypto.randomUUID(),
		resourceId: body.resourceId,
		resourceTypeId,
		siteId: resource?.siteId ?? DEMO_SITE_ID,
		memberId,
		start: body.start,
		end: body.end,
		status,
		customFieldValues: body.customFieldValues ?? {},
		appliedConfig,
		history: [
			{
				toStatus: status,
				occurredAt: now,
				actor: { type: 'user', id: memberId },
			},
		],
		createdAt: now,
		updatedAt: now,
	};
	bookings = [created, ...bookings];
	return { status: 201, body: created };
}

export function getBookingOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	return found ? { status: 200, body: found } : notFound('No booking with that id.');
}

export function checkInOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'confirmed') {
		return invalidTransition(`Cannot check in a booking in status ${found.status}.`);
	}

	if (!found.appliedConfig.checkIn.required) {
		return invalidTransition('This resource type does not use check-in.');
	}

	// Mirrors `isCheckInOpen` (booking-ui/check-in-window.ts) — duplicated
	// rather than imported since booking-ui depends on this package, not the
	// other way around.
	const { opensMinutesBefore, noShowAfterMinutes } = found.appliedConfig.checkIn;
	const startMs = new Date(found.start).getTime();
	const opensAt = startMs - opensMinutesBefore * 60_000;
	const closesAt = startMs + noShowAfterMinutes * 60_000;
	const nowMs = Date.now();
	if (nowMs < opensAt || nowMs >= closesAt) {
		return invalidTransition('Check-in is not open for this booking right now.');
	}

	return {
		status: 200,
		body: transition(found, 'checked_in', { type: 'user', id: found.memberId }),
	};
}

export function completeOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'checked_in') {
		return invalidTransition(`Cannot complete a booking in status ${found.status}.`);
	}
	return {
		status: 200,
		body: transition(found, 'completed', { type: 'system' }),
	};
}

export function noShowOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'confirmed') {
		return invalidTransition(`Cannot mark a booking in status ${found.status} as no-show.`);
	}
	return {
		status: 200,
		body: transition(found, 'no_show', { type: 'system' }),
	};
}

/**
 * Whether `now` is still before a booking's cancellation cutoff
 * (docs/domain/booking.md's cancellation policy). Mirrors
 * `@booking-core/booking-ui`'s `isCancelOpen` — duplicated rather than
 * imported, since this mock engine is deliberately framework/package-free
 * (see this file's own header comment) and a frontend display package isn't
 * something the "server" side should depend on.
 */
function isWithinCancelWindow(booking: Booking, now: number): boolean {
	const start = new Date(booking.start).getTime();
	const cutoff = start - booking.appliedConfig.cancellation.allowedUntilMinutesBefore * 60_000;
	return now < cutoff;
}

export function cancelOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (!ACTIVE_STATUSES.has(found.status) || found.status === 'checked_in') {
		return invalidTransition(`Cannot cancel a booking in status ${found.status}.`);
	}
	if (!isWithinCancelWindow(found, Date.now())) {
		return invalidTransition('Too close to the start time to cancel this booking.');
	}
	return {
		status: 200,
		body: transition(found, 'cancelled', { type: 'user', id: found.memberId }),
	};
}

export function approveOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'pending_approval') {
		return invalidTransition(`Cannot approve a booking in status ${found.status}.`);
	}
	return { status: 200, body: transition(found, 'confirmed', { type: 'system' }) };
}

export function rejectOp(bookingId: string, body: RejectBookingRequest): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'pending_approval') {
		return invalidTransition(`Cannot reject a booking in status ${found.status}.`);
	}
	return { status: 200, body: transition(found, 'rejected', { type: 'system' }, body.reason) };
}

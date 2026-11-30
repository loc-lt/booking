import type {
	Actor,
	AppliedConfig,
	Booking,
	BookingHistoryEntry,
	CreateBookingRequest,
	FieldError,
	RejectBookingRequest,
	RuleImpactRequest,
	RuleImpactResult,
	RuleReason,
	UpcomingBookingSummary,
} from '../generated/models';
import { openingWindowsForDate } from '../opening-windows';
import { currentOffsetFor, isoStringAtOffset, nowInSiteOffset } from '../timezone';
import { uuidv7 } from '../uuid';
import { exceptionsCovering } from './availabilityExceptionsOperations';
import { resolveBookingForm, validateBookingFormRequest } from './bookingFormsOperations';
import { extraError, resolveExtras } from './extrasOperations';
import { createPaymentForBooking, DEMO_COURT_PAYMENT_ID, findPayment } from './paymentsOperations';
import {
	COURT_1_ID,
	DEMO_SITE_ID,
	DEMO_SITE_TIMEZONE_OFFSET,
	effectiveHoursForResource,
	findResource,
	findResourceType,
	findSite,
	HANOI_SITE_ID,
	isResourceOpen,
	listAllResources,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	type OperationResult,
	PHONE_BOOTH_1_ID,
	PHONE_BOOTH_TYPE_ID,
	paginate,
	SPORTS_COURT_TYPE_ID,
	validateMultiReferenceValues,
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
 * No staff/operator auth exists yet (docs/architecture.md); approve, reject,
 * complete and no-show are only ever reached by a console operator clicking
 * a button (this module models no timer/automated path to any of them), so
 * they attribute to this one fixed demo id rather than `{ type: 'system' }`,
 * which is reserved for an actual automated trigger once one exists.
 */
const DEMO_OPERATOR_ID = '0193f4c9-7ac1-7fda-9c3e-5b2d8f6a4c1e';

/**
 * The demo has one seeded member and no membership/group management screen
 * yet, so every booking is evaluated as made by a "guest" — enough for rules
 * scoped to that group (e.g. docs/examples/rule.json's "guests max 2h") to
 * actually fire against the one member the demo can book as.
 */
const DEMO_MEMBER_ROLES = ['guest'];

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
			siteId: HANOI_SITE_ID,
			memberId: MEMBER_ID,
			start: isoStringAtOffset(nowMs - 5 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			end: isoStringAtOffset(nowMs + 55 * 60_000, DEMO_SITE_TIMEZONE_OFFSET),
			status: 'awaiting_payment',
			paymentId: DEMO_COURT_PAYMENT_ID,
			customFieldValues: {},
			appliedConfig: {
				flowConfigVersion: 1,
				ruleSetVersion: 1,
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				cancellation: { allowedUntilMinutesBefore: 120 },
				payment: structuredClone(findResourceType(SPORTS_COURT_TYPE_ID)?.flowConfig.payment),
			},
			history: [
				{
					toStatus: 'awaiting_payment',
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
// Save the submission-time approval decision while payment is pending. Rules
// published later must not change an existing booking's route through review.
const paymentResumeStatuses = new Map<string, 'pending_approval' | 'confirmed'>();

/**
 * `POST /bookings` idempotency store (contracts/openapi.yaml's `IdempotencyKey`
 * parameter): key -> the exact request body it was first used with (as JSON,
 * good enough for a mock's equality check — not a real digest) and the
 * response that request produced, replayed verbatim on a repeat. Scoped to
 * this module's lifetime, not the real 48-hour TTL the BE design describes —
 * a mock doesn't need to expire these. Shared by both consumers of this
 * operations module (mock-server over HTTP, the in-browser MSW handler), so
 * neither re-implements the required/replay/conflict rules on its own.
 */
const idempotencyKeys = new Map<string, { bodyHash: string; result: OperationResult<unknown> }>();

/** Restores the seeded bookings. Call between tests. */
export function resetBookingsState(): void {
	bookings = seedBookings();
	idempotencyKeys.clear();
	paymentResumeStatuses.clear();
}

/** Plain lookup (not wrapped in an `OperationResult`) for other operations that need the live bookings list, e.g. availabilityExceptionsOperations.ts's `createAvailabilityExceptionOp` reporting which bookings a new block overlaps. */
export function listAllBookings(): Booking[] {
	return bookings;
}

/** Temporary mock implementation for the planned upcoming-booking summary API. */
export function upcomingBookingSummaryOp(
	nowMs = Date.now(),
): OperationResult<UpcomingBookingSummary> {
	const summaries = new Map<string, { upcomingBookingCount: number; nextBookingStart: string }>();
	for (const booking of bookings) {
		if (!ACTIVE_STATUSES.has(booking.status) || new Date(booking.start).getTime() <= nowMs)
			continue;
		const existing = summaries.get(booking.resourceId);
		if (!existing) {
			summaries.set(booking.resourceId, {
				upcomingBookingCount: 1,
				nextBookingStart: booking.start,
			});
			continue;
		}
		existing.upcomingBookingCount += 1;
		if (new Date(booking.start).getTime() < new Date(existing.nextBookingStart).getTime()) {
			existing.nextBookingStart = booking.start;
		}
	}

	return {
		status: 200,
		body: {
			resources: [...summaries]
				.map(([resourceId, summary]) => ({ resourceId, ...summary }))
				.sort((a, b) => a.nextBookingStart.localeCompare(b.nextBookingStart)),
		},
	};
}

function validationFailed(errors: FieldError[]): OperationResult<unknown> {
	return {
		status: 422,
		body: {
			type: 'about:blank',
			title: 'Validation failed',
			status: 422,
			code: 'VALIDATION_FAILED',
			errors,
		},
	};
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

// Excludes `completed` deliberately, unlike `BLOCKING_STATUSES` in
// booking-ui's booking-occupancy.ts: a completed booking isn't "active" for
// rule-evaluation purposes like counting toward a booking quota, even though
// it still blocks the calendar slot it occupied.
const ACTIVE_STATUSES = new Set([
	'awaiting_payment',
	'pending_approval',
	'confirmed',
	'checked_in',
]);

/** The reason text to surface for a `block` exception closing a resource/site, falling back the same way `AvailabilityResponse.closedReason` does (contracts/openapi.yaml): its `note`, else its `reasonCode`, else a generic string. */
function closedReasonFor(exception: { note?: string | null; reasonCode?: string | null }): string {
	return exception.note ?? exception.reasonCode ?? 'This resource is closed for this time.';
}

function extraOpeningsForResource(resourceId: string, start: string, end: string) {
	const resource = findResource(resourceId);
	return exceptionsCovering({
		resourceId,
		siteId: resource?.siteId,
		resourceTypeId: resource?.resourceTypeId,
		start,
		end,
		kind: 'open',
	});
}

function isResourceFree(resourceId: string, start: string, end: string): boolean {
	const resource = findResource(resourceId);
	if (
		resource &&
		(resource.status !== 'active' ||
			!isResourceOpen(resourceId, start, end, extraOpeningsForResource(resourceId, start, end)))
	) {
		return false;
	}
	const resourceTypeId = resource?.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	const siteId = resource?.siteId ?? DEMO_SITE_ID;
	if (exceptionsCovering({ resourceId, resourceTypeId, siteId, start, end }).length > 0) {
		return false;
	}
	const bufferMinutes = findResourceType(resourceTypeId)?.availabilityConfig?.bufferMinutes ?? 0;
	return !bookings.some(
		(booking) =>
			(booking.resourceId === resourceId ||
				booking.extras?.some((extra) => extra.resourceId === resourceId)) &&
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
	const occurredAt = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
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

export function searchAvailabilityOp(query: {
	siteId?: string | null;
	resourceTypeId?: string | null;
	resourceId?: string | null;
	date?: string | null;
}): OperationResult<unknown> {
	const siteId = query.siteId ?? DEMO_SITE_ID;
	const resourceTypeId = query.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	const date = query.date ?? '2026-12-15';
	const site = findSite(siteId);
	if (!site) return notFound('No site with that id.');
	if (site.status === 'closed') {
		return {
			status: 200,
			body: {
				siteId,
				resourceTypeId,
				date,
				slotMinutes: findResourceType(resourceTypeId)?.availabilityConfig?.slotMinutes ?? 30,
				closedReason: 'This site is closed.',
				slots: [],
			},
		};
	}

	const eligibleResources = listAllResources().filter(
		(resource) =>
			resource.siteId === siteId &&
			resource.resourceTypeId === resourceTypeId &&
			resource.status === 'active' &&
			(!query.resourceId || resource.id === query.resourceId),
	);
	const resourceIds = eligibleResources.map((resource) => resource.id);

	const slotMinutes = findResourceType(resourceTypeId)?.availabilityConfig?.slotMinutes ?? 30;
	const offset = currentOffsetFor(site.timezone, new Date(`${date}T12:00:00Z`));
	const formatTime = (minutes: number) =>
		`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
	const candidateStarts = new Set<number>();
	const nextDay = new Date(`${date}T00:00:00Z`);
	nextDay.setUTCDate(nextDay.getUTCDate() + 1);
	const nextDate = nextDay.toISOString().slice(0, 10);
	for (const resource of eligibleResources) {
		const extraOpenings = extraOpeningsForResource(
			resource.id,
			`${date}T00:00:00${offset}`,
			`${nextDate}T00:00:00${offset}`,
		);
		for (const range of openingWindowsForDate(
			date,
			effectiveHoursForResource(resource).weekly,
			extraOpenings,
			site.timezone,
		)) {
			for (
				let start = Math.ceil(range.startMinutes);
				start + slotMinutes <= range.endMinutes;
				start += slotMinutes
			)
				candidateStarts.add(start);
		}
	}

	const slots = [...candidateStarts]
		.sort((a, b) => a - b)
		.map((startMinutes) => {
			const start = `${date}T${formatTime(startMinutes)}:00${offset}`;
			const endMinutes = startMinutes + slotMinutes;
			const end =
				endMinutes === 1440
					? `${nextDate}T00:00:00${offset}`
					: `${date}T${formatTime(endMinutes)}:00${offset}`;
			return {
				start,
				end,
				resourceIds: resourceIds.filter((resourceId) => isResourceFree(resourceId, start, end)),
			};
		});

	// Whole-day range, in this site's own offset — a `block` exception covering
	// every minute of it closes the whole response (docs/api.md's AvailabilityResponse
	// `closedReason`), not just individual slots the way a partial-day exception would.
	const dayStart = `${date}T00:00:00${offset}`;
	const dayEnd = `${date}T23:59:59${offset}`;
	const coversWholeDay = (exception: { start: string; end: string }) =>
		new Date(exception.start).getTime() <= new Date(dayStart).getTime() &&
		new Date(exception.end).getTime() >= new Date(dayEnd).getTime();
	const siteOrTypeException = exceptionsCovering({
		siteId,
		resourceTypeId,
		start: dayStart,
		end: dayEnd,
	}).find(coversWholeDay);
	const resourceExceptions = resourceIds.map((resourceId) =>
		exceptionsCovering({ resourceId, start: dayStart, end: dayEnd }).find(coversWholeDay),
	);
	// A site-wide or site-plus-type exception closes the day on its own;
	// otherwise every resource in this search needs its own covering exception.
	const blockingException =
		siteOrTypeException ??
		(resourceExceptions.length > 0 && resourceExceptions.every(Boolean)
			? resourceExceptions[0]
			: undefined);
	const closedReason = blockingException
		? closedReasonFor(blockingException)
		: slots.length === 0
			? 'This site is closed on this day.'
			: undefined;

	return { status: 200, body: { siteId, resourceTypeId, date, slotMinutes, closedReason, slots } };
}

export function listBookingsOp(query: {
	resourceId?: string | null;
	resourceTypeId?: string | null;
	siteId?: string | null;
	memberId?: string | null;
	status?: string | null;
	/** Only bookings overlapping [from, to], inclusive (contracts/openapi.yaml's GET /bookings). */
	from?: string | null;
	to?: string | null;
	limit?: string | null;
	cursor?: string | null;
}): OperationResult<{ data: Booking[]; nextCursor: string | null }> {
	const fromMs = query.from ? new Date(query.from).getTime() : null;
	const toMs = query.to ? new Date(query.to).getTime() : null;
	const filtered = bookings.filter(
		(booking) =>
			(!query.resourceId ||
				booking.resourceId === query.resourceId ||
				booking.extras?.some((extra) => extra.resourceId === query.resourceId)) &&
			(!query.resourceTypeId || booking.resourceTypeId === query.resourceTypeId) &&
			(!query.siteId || booking.siteId === query.siteId) &&
			(!query.memberId || booking.memberId === query.memberId) &&
			(!query.status || booking.status === query.status) &&
			// Overlap, not "starts within" — matches ruleImpactOp's own [from, to]
			// filter below, so the calendar's listBookings and a rule's impact
			// preview can never disagree about which bookings are "in range".
			(fromMs === null || new Date(booking.end).getTime() >= fromMs) &&
			(toMs === null || new Date(booking.start).getTime() <= toMs),
	);
	return { status: 200, body: paginate(filtered, query.limit, query.cursor) };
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
				memberRoles: DEMO_MEMBER_ROLES,
				activeBookingStarts: bookings
					.filter((b) => b.memberId === booking.memberId && ACTIVE_STATUSES.has(b.status))
					.map((b) => b.start),
			}),
		)
		.filter((context) => scopeMatches(body.scope, context.booking));

	const affectedCount = contexts.filter((context) => conditionMatches(body.when, context)).length;

	return {
		status: 200,
		body: {
			bookingsInRange: contexts.length,
			affectedCount,
			// The contract's impact decision has no `set_price` yet although the backend can
			// answer it (open item G10); cast until that gap is settled.
			decision: body.consequence as RuleImpactResult['decision'],
		},
	};
}

/**
 * Required on every `POST /bookings` (contracts/openapi.yaml's `IdempotencyKey`
 * parameter): missing entirely is a validation failure, the same key replayed
 * with the same body returns the original booking (`Idempotent-Replayed: true`
 * on the `OperationResult`'s `headers`), and the same key with a different
 * body is `422 VALIDATION_FAILED` — a client bug, not a retry. Only a
 * successful creation is remembered under the key, so a denied/slot-taken
 * attempt doesn't "use up" the key — nothing was created, so the same key
 * can still retry once the problem's fixed.
 */
export function createBookingOp(
	body: CreateBookingRequest,
	idempotencyKey?: string | null,
	preview = false,
): OperationResult<unknown> {
	if (!idempotencyKey) {
		return validationFailed([
			{ field: 'Idempotency-Key', message: 'The Idempotency-Key header is required.' },
		]);
	}

	const bodyHash = JSON.stringify(body);
	const existing = preview ? undefined : idempotencyKeys.get(idempotencyKey);
	if (existing) {
		if (existing.bodyHash !== bodyHash) {
			return validationFailed([
				{
					field: 'Idempotency-Key',
					message: 'This key was already used to create a different booking.',
				},
			]);
		}
		return {
			...existing.result,
			headers: { ...existing.result.headers, 'Idempotent-Replayed': 'true' },
		};
	}

	// The demo's always-seeded meeting room isn't itself in resourceTypesOperations'
	// seed data, so fall back to its fixed type/site when the resource isn't found
	// there (e.g. a type created via the console that hasn't added this resource).
	if (listAllResources().some((row) => row.id === body.resourceId && row.status === 'archived'))
		return notFound('No resource with that id.');
	const formError = validateBookingFormRequest(body);
	if (formError) return formError;
	const resource = findResource(body.resourceId);
	const selectedExtras = resolveExtras(resource, body.extras ?? []);
	if (!selectedExtras)
		return extraError('An extra is unavailable, duplicated, or exceeds its quantity limit.');
	for (const extra of selectedExtras) {
		if (extra.resourceId && !isResourceFree(extra.resourceId, body.start, body.end))
			return slotTaken(`${extra.name} is unavailable at this time.`);
	}

	const resourceTypeId = resource?.resourceTypeId ?? MEETING_ROOM_TYPE_ID;
	const resourceType = findResourceType(resourceTypeId);
	const referenceErrors = validateMultiReferenceValues(
		(resourceType?.fields ?? []).filter((field) => field.scope === 'booking'),
		body.customFieldValues ?? {},
	);
	if (referenceErrors.length) return validationFailed(referenceErrors);

	const memberId = body.memberId ?? MEMBER_ID;
	if (
		resource &&
		!isResourceOpen(
			resource.id,
			body.start,
			body.end,
			extraOpeningsForResource(resource.id, body.start, body.end),
		)
	) {
		return bookingDenied([
			{ ruleId: 'availability.hours', message: 'This resource is closed at the requested time.' },
		]);
	}

	const blockingException = exceptionsCovering({
		resourceId: body.resourceId,
		resourceTypeId,
		siteId: resource?.siteId ?? DEMO_SITE_ID,
		start: body.start,
		end: body.end,
	})[0];
	if (blockingException) {
		return slotTaken(`This resource is closed for ${closedReasonFor(blockingException)}.`);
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
			memberRoles: DEMO_MEMBER_ROLES,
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
				...structuredClone(resourceType.flowConfig),
			}
		: SEEDED_APPLIED_CONFIG;
	const extraTotal = selectedExtras.reduce((total, extra) => total + extra.amountMinor, 0);
	const baseUnit =
		appliedConfig.payment?.mode !== 'none' || decision.requiresPayment
			? (appliedConfig.payment?.amountMinor ?? 0)
			: 0;
	const basePrice =
		appliedConfig.payment?.per === 'hour'
			? Math.ceil((baseUnit * (Date.parse(body.end) - Date.parse(body.start))) / 3600000)
			: baseUnit;
	const totalAmountMinor = basePrice + extraTotal;
	if (
		!preview &&
		body.expectedTotalMinor !== undefined &&
		body.expectedTotalMinor !== totalAmountMinor
	)
		return extraError('The price changed. Review the booking again.');
	const paymentPolicy = appliedConfig.payment
		? { ...appliedConfig.payment, amountMinor: totalAmountMinor }
		: undefined;
	const paymentIsRequired =
		decision.requiresPayment || (paymentPolicy !== undefined && paymentPolicy.mode !== 'none');
	if (paymentIsRequired && !paymentPolicy?.amountMinor) {
		return bookingDenied([
			{
				ruleId: 'payment.configuration',
				message: 'Payment is required, but this resource type has no payment amount configured.',
			},
		]);
	}
	const needsApproval = appliedConfig.confirmation === 'approval' || decision.requiresApproval;
	// Rules may add an early payment gate; otherwise the policy determines
	// whether payment happens before review, after review, or before completion.
	const paymentBeforeReview = decision.requiresPayment || paymentPolicy?.mode === 'upfront';
	const status =
		paymentBeforeReview || (paymentPolicy?.mode === 'confirm' && !needsApproval)
			? 'awaiting_payment'
			: needsApproval
				? 'pending_approval'
				: 'confirmed';
	if (preview)
		return {
			status: 200,
			body: {
				allowed: true,
				slotFree: true,
				status,
				reasons: [],
				extras: selectedExtras,
				price: {
					amountMinor: totalAmountMinor,
					currency: 'VND',
					breakdown: { extras: selectedExtras },
				},
				appliedConfig,
				trace: [],
			},
		};
	const now = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
	const bookingId = uuidv7();
	const paymentId =
		paymentPolicy && (status === 'awaiting_payment' || paymentPolicy.mode === 'complete')
			? createPaymentForBooking(bookingId, paymentPolicy, status === 'awaiting_payment').id
			: undefined;
	if (status === 'awaiting_payment') {
		paymentResumeStatuses.set(bookingId, needsApproval ? 'pending_approval' : 'confirmed');
	}
	const created: Booking = {
		id: bookingId,
		resourceId: body.resourceId,
		resourceTypeId,
		siteId: resource?.siteId ?? DEMO_SITE_ID,
		memberId,
		start: body.start,
		end: body.end,
		status,
		customFieldValues: body.customFieldValues ?? {},
		formSnapshot: { ...resolveBookingForm(resource), origin: 'snapshot' },
		extras: selectedExtras,
		totalAmountMinor,
		currency: 'VND',
		appliedConfig,
		paymentId,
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
	const result: OperationResult<unknown> = { status: 201, body: created };
	idempotencyKeys.set(idempotencyKey, { bodyHash, result });
	return result;
}

export function getBookingOp(bookingId: string): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	return found ? { status: 200, body: found } : notFound('No booking with that id.');
}

/** Resume the saved lifecycle decision after the transport records payment. */
export function onPaymentPaid(bookingId: string): void {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (found?.status !== 'awaiting_payment' || !found.paymentId) return;
	if (findPayment(found.paymentId)?.status !== 'paid') return;

	const toStatus =
		paymentResumeStatuses.get(bookingId) ??
		(found.appliedConfig.confirmation === 'approval' ? 'pending_approval' : 'confirmed');
	transition(found, toStatus, { type: 'system' });
	paymentResumeStatuses.delete(bookingId);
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
	if (
		found.appliedConfig.payment?.mode === 'complete' &&
		(!found.paymentId || findPayment(found.paymentId)?.status !== 'paid')
	) {
		return invalidTransition('Payment must be received before this booking can be completed.');
	}
	return {
		status: 200,
		body: transition(found, 'completed', { type: 'user', id: DEMO_OPERATOR_ID }),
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
		body: transition(found, 'no_show', { type: 'user', id: DEMO_OPERATOR_ID }),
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
	const paymentPolicy = found.appliedConfig.payment;
	if (
		paymentPolicy?.mode === 'confirm' &&
		(!found.paymentId || findPayment(found.paymentId)?.status !== 'paid')
	) {
		const paymentId = found.paymentId ?? createPaymentForBooking(found.id, paymentPolicy).id;
		paymentResumeStatuses.set(found.id, 'confirmed');
		return {
			status: 200,
			body: transition({ ...found, paymentId }, 'awaiting_payment', {
				type: 'user',
				id: DEMO_OPERATOR_ID,
			}),
		};
	}
	return {
		status: 200,
		body: transition(found, 'confirmed', { type: 'user', id: DEMO_OPERATOR_ID }),
	};
}

export function rejectOp(bookingId: string, body: RejectBookingRequest): OperationResult<unknown> {
	const found = bookings.find((booking) => booking.id === bookingId);
	if (!found) return notFound('No booking with that id.');
	if (found.status !== 'pending_approval') {
		return invalidTransition(`Cannot reject a booking in status ${found.status}.`);
	}
	return {
		status: 200,
		body: transition(found, 'rejected', { type: 'user', id: DEMO_OPERATOR_ID }, body.reason),
	};
}

export function previewBookingOp(body: CreateBookingRequest): OperationResult<unknown> {
	return createBookingOp(body, 'preview-only', true);
}

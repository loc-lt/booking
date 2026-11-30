import type {
	AvailabilityException,
	AvailabilityExceptionKind,
	Booking,
	CreateAvailabilityExceptionRequest,
	FieldError,
} from '../generated/models';
import { nowInSiteOffset } from '../timezone';
import { uuidv7 } from '../uuid';
import {
	DEMO_SITE_TIMEZONE_OFFSET,
	findResource,
	findResourceType,
	findSite,
	MEETING_ROOM_A_ID,
	type OperationResult,
	paginate,
} from './resourceTypesOperations';

/**
 * Transport-agnostic availability-exception operations: the same demo
 * "backend" logic used by the in-browser MSW scenario
 * (availabilityExceptionsStore.ts, for solo dev and tests) and by the shared
 * mock server (mock-server/, so console and member see each other's data).
 * Kept framework-free so both can call it.
 *
 * Deliberately imports nothing from bookingsOperations.ts: bookingsOperations
 * already imports `exceptionsCovering` from this file (createBookingOp and
 * searchAvailabilityOp need it to know what's blocked), so this file taking
 * anything back from bookingsOperations.ts would make the two statically
 * import each other. `createAvailabilityExceptionOp` below needs the live
 * bookings list too (to report `affectedBookings`), so instead of importing
 * it, it takes the current bookings as a parameter — the caller (the MSW
 * store, the mock server) already imports both modules, so it can pass
 * bookingsOperations.ts's `listAllBookings()` through without either
 * operations file depending on the other.
 */

const MEETING_ROOM_CHRISTMAS_EXCEPTION_ID = '0193f4cb-1a2b-7c3d-9e4f-0a1b2c3d4e5f';

function seedAvailabilityExceptions(): AvailabilityException[] {
	return [
		{
			// Same demo moment the old resource-type-level `blackoutDates` seed
			// covered (see resourceTypesOperations.ts's history) — now a
			// resource-scoped exception instead of a row in the meeting room
			// type's config. Pick 2026-12-25 in the date picker to see it.
			id: MEETING_ROOM_CHRISTMAS_EXCEPTION_ID,
			resourceId: MEETING_ROOM_A_ID,
			kind: 'block',
			start: `2026-12-25T00:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			end: `2026-12-25T23:59:59${DEMO_SITE_TIMEZONE_OFFSET}`,
			reasonCode: 'public_holiday',
			note: 'Christmas Day',
			createdAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
	];
}

let exceptions = seedAvailabilityExceptions();

/** Restores the seeded availability exceptions. Call between tests. */
export function resetAvailabilityExceptionsState(): void {
	exceptions = seedAvailabilityExceptions();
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

export function listAvailabilityExceptionsOp(
	query: {
		siteId?: string | null;
		resourceTypeId?: string | null;
		resourceId?: string | null;
		limit?: string | null;
		cursor?: string | null;
	} = {},
): OperationResult<{ data: AvailabilityException[]; nextCursor: string | null }> {
	const filtered = exceptions.filter(
		(exception) =>
			(!query.siteId || exception.siteId === query.siteId) &&
			(!query.resourceTypeId || exception.resourceTypeId === query.resourceTypeId) &&
			(!query.resourceId || exception.resourceId === query.resourceId),
	);
	return { status: 200, body: paginate(filtered, query.limit, query.cursor) };
}

/** Mirrors `ACTIVE_STATUSES` in bookingsOperations.ts — duplicated rather than imported, so this file never needs a static import from it (see this file's header comment). */
const ACTIVE_BOOKING_STATUSES = new Set([
	'awaiting_payment',
	'pending_approval',
	'confirmed',
	'checked_in',
]);

function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
	return (
		new Date(aStart).getTime() < new Date(bEnd).getTime() &&
		new Date(bStart).getTime() < new Date(aEnd).getTime()
	);
}

/** Every real, still-active booking a `block` exception overlaps (contracts/openapi.yaml's `CreateAvailabilityExceptionResponse.affectedBookings`) within the exception's site, site-plus-resource-type, or resource scope. */
function computeAffectedBookings(
	exception: Pick<
		AvailabilityException,
		'siteId' | 'resourceTypeId' | 'resourceId' | 'start' | 'end'
	>,
	allBookings: Booking[],
): Booking[] {
	return allBookings.filter((booking) => {
		if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) return false;
		const scopeMatches = exception.resourceId
			? booking.resourceId === exception.resourceId ||
				booking.extras?.some((extra) => extra.resourceId === exception.resourceId)
			: booking.siteId === exception.siteId &&
				(!exception.resourceTypeId || booking.resourceTypeId === exception.resourceTypeId);
		return scopeMatches && overlaps(exception.start, exception.end, booking.start, booking.end);
	});
}

/**
 * Creates a block or extra-opening exception (contracts/openapi.yaml's
 * `POST /availability-exceptions`). `allBookings` is the live bookings list
 * (bookingsOperations.ts's `listAllBookings()`), passed in by the caller
 * rather than imported — see this file's header comment.
 */
export function createAvailabilityExceptionOp(
	body: CreateAvailabilityExceptionRequest,
	allBookings: Booking[],
): OperationResult<unknown> {
	const hasSiteId = body.siteId !== undefined;
	const hasResourceTypeId = body.resourceTypeId !== undefined;
	const hasResourceId = body.resourceId !== undefined;
	const hasValidScope =
		(hasResourceId && !hasSiteId && !hasResourceTypeId) || (hasSiteId && !hasResourceId);
	if (!hasValidScope) {
		return validationFailed([
			{
				field: 'siteId',
				message: 'Use siteId, siteId with resourceTypeId, or resourceId as the blackout scope.',
			},
			{
				field: 'resourceTypeId',
				message: 'resourceTypeId must be paired with siteId and cannot be paired with resourceId.',
			},
			{
				field: 'resourceId',
				message: 'resourceId cannot be paired with siteId or resourceTypeId.',
			},
		]);
	}
	if (body.resourceId && !findResource(body.resourceId)) {
		return notFound('No resource with that id.');
	}
	if (body.siteId && !findSite(body.siteId)) {
		return notFound('No site with that id.');
	}
	if (body.resourceTypeId && !findResourceType(body.resourceTypeId)) {
		return notFound('No resource type with that id.');
	}

	const created: AvailabilityException = {
		id: uuidv7(),
		siteId: body.siteId,
		resourceTypeId: body.resourceTypeId,
		resourceId: body.resourceId,
		kind: body.kind,
		start: body.start,
		end: body.end,
		reasonCode: body.reasonCode,
		note: body.note,
		createdAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
	};
	exceptions = [created, ...exceptions];

	const affectedBookings =
		body.kind === 'block' ? computeAffectedBookings(created, allBookings) : [];
	return { status: 201, body: { exception: created, affectedBookings } };
}

export function deleteAvailabilityExceptionOp(exceptionId: string): OperationResult<unknown> {
	const found = exceptions.find((exception) => exception.id === exceptionId);
	if (!found) return notFound('No availability exception with that id.');
	exceptions = exceptions.filter((exception) => exception.id !== exceptionId);
	return { status: 204, body: undefined };
}

/**
 * Plain lookup (not wrapped in an `OperationResult`) for other operations
 * that need to know what's blocked/opened over a range — e.g.
 * bookingsOperations.ts's `createBookingOp`/`searchAvailabilityOp`. Matches
 * an exception scoped to `resourceId`, `siteId`, or `siteId` plus
 * `resourceTypeId` whose half-open `[start, end)` overlaps the given range,
 * i.e. `exception.start < end && exception.end > start`. Defaults to `kind:
 * "block"`, since that's what every current caller checks for.
 */
export function exceptionsCovering(params: {
	siteId?: string;
	resourceTypeId?: string;
	resourceId?: string;
	start: string;
	end: string;
	kind?: AvailabilityExceptionKind;
}): AvailabilityException[] {
	const kind = params.kind ?? 'block';
	const startMs = new Date(params.start).getTime();
	const endMs = new Date(params.end).getTime();
	return exceptions.filter((exception) => {
		if (exception.kind !== kind) return false;
		const scopeMatches = exception.resourceId
			? params.resourceId === exception.resourceId
			: exception.resourceTypeId
				? params.siteId === exception.siteId && params.resourceTypeId === exception.resourceTypeId
				: params.siteId === exception.siteId;
		if (!scopeMatches) return false;
		return (
			new Date(exception.start).getTime() < endMs && new Date(exception.end).getTime() > startMs
		);
	});
}

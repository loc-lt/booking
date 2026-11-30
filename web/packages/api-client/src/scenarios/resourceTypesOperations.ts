import type {
	AvailabilityException,
	Booking,
	BulkResourceActionRequest,
	BulkResourceActionResult,
	CreateResourceRequest,
	CreateResourceTypeRequest,
	CreateSiteRequest,
	FieldDefinition,
	FieldError,
	OpeningHours,
	OpeningHoursRange,
	Resource,
	ResourceType,
	SetOpeningHoursRequest,
	SetResourceMaintenanceRequest,
	Site,
	UpdateResourceRequest,
	UpdateResourceTypeRequest,
	UpdateSiteRequest,
} from '../generated/models';
import { clockMinutes, localScheduleTime, openingWindowsForDate } from '../opening-windows';
import { currentOffsetFor, nowInSiteOffset } from '../timezone';
import { uuidv7 } from '../uuid';
import {
	resetBookingFormsState,
	resourceFormAssignment,
	validBookingForm,
} from './bookingFormsOperations';
import {
	extraError,
	hasEquipmentService,
	resetExtrasState,
	validExtraIds,
	withServiceAssignments,
} from './extrasOperations';

/**
 * Transport-agnostic resource type/resource operations: the same demo "backend"
 * logic used by the in-browser MSW scenario (resourceTypesStore.ts, for solo
 * dev and tests) and by the shared mock server (mock-server/, so console and
 * member see each other's data). Kept framework-free so both can call it.
 */

export interface OperationResult<T> {
	status: number;
	body: T;
	/** Extra response headers beyond `Content-Type` (e.g. `Idempotent-Replayed`). */
	headers?: Record<string, string>;
}

/** The contract's `Limit`/`Cursor` parameters (components/parameters/Limit, Cursor): 1-100, default 50. */
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/**
 * Cursor pagination shared by every list operation (listResourceTypesOp,
 * listResourcesOp, listBookingsOp, listRulesOp — docs/api.md's "Lists" row).
 * The cursor scheme: `cursor` is just the offset into `items` already
 * returned, stringified — opaque to the caller, stable for this mock's
 * never-reordered-within-a-process lists. `items` must already be filtered
 * and sorted before calling this.
 */
export function paginate<T>(
	items: T[],
	limit?: string | null,
	cursor?: string | null,
): { data: T[]; nextCursor: string | null } {
	const offset = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
	const parsedLimit = limit ? Number.parseInt(limit, 10) : DEFAULT_LIMIT;
	const effectiveLimit = Math.min(
		MAX_LIMIT,
		Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_LIMIT),
	);
	const data = items.slice(offset, offset + effectiveLimit);
	const nextOffset = offset + data.length;
	return { data, nextCursor: nextOffset < items.length ? String(nextOffset) : null };
}

/** Shared with bookingsOperations.ts and rulesOperations.ts, which both need the same demo site. */
export const DEMO_SITE_ID = '0193f4c2-8b4c-7d4f-9f3b-2a0c7d6e5f4b';
export const HANOI_SITE_ID = '0193f4c2-8b4c-7d4f-9f3b-3b1d8e7f6a5c';
/**
 * This site's IANA timezone — what `getSiteOp` returns to the frontend
 * (`Site.timezone`), so the console and member apps always agree on how to
 * read/write a time instead of each guessing (or hardcoding) one of their
 * own, and daylight saving resolves correctly for zones that observe it.
 */
export const DEMO_SITE_TIMEZONE = 'Asia/Ho_Chi_Minh';
/**
 * This site's current UTC offset, derived from `DEMO_SITE_TIMEZONE` — the
 * single source every seed timestamp below is written in. Vietnam has no
 * daylight saving, so this is also always equal to `Site.currentOffset`;
 * changing `DEMO_SITE_TIMEZONE` to a DST-observing zone is all a deployment
 * elsewhere would need, though seed timestamps here would then need to vary
 * by season too.
 */
export const DEMO_SITE_TIMEZONE_OFFSET = currentOffsetFor(DEMO_SITE_TIMEZONE);
/** Exported (like TABLE_TYPE_ID/TABLE_A_ID above) so bookingsOperations.ts's dynamic-time seeded booking can reference Phone Booth 1 without a circular import. */
export const PHONE_BOOTH_TYPE_ID = '0193f4c2-7a3b-7c3e-8e2a-1f9b6c5d4e3a';
export const PHONE_BOOTH_1_ID = '0193f4c2-9c5d-7e5a-af4c-3b1d8e7f6a5c';
const TABLE_TYPE_ID = '0193f4c2-7a3b-7c3e-8e2a-2f0c7d6e5f4b';
const CONFERENCE_ROOM_TYPE_ID = '0193f4c2-7a3b-7c3e-8e2a-3f1c7d6e5f4b';
const TABLE_A_ID = '0193f4c3-2c3d-7b4e-af5d-6d4f1a0b9c8e';
const TABLE_B_ID = '0193f4c3-3d4e-7c5f-8a6e-7e5a2b1c0d9f';

/** Shared with bookingsOperations.ts, whose seeded bookings are against this type/resource — defined here (not there) so both can see them without a circular import. */
export const MEETING_ROOM_TYPE_ID = '0193f4c4-2d6e-7f6b-ba5d-4c2e9f8a7b6c';
export const MEETING_ROOM_A_ID = '0193f4c4-3e7f-7a7c-ab6e-5d3f0a9b8c7d';

/**
 * A seeded "sports court" resource type, alongside the phone booth/table
 * (co-working) and conference/meeting room (company office) seeds, so all
 * three run on the same core via configuration alone. Exported (like
 * MEETING_ROOM_* above) so bookingsOperations.ts's dynamic-time seeded
 * booking can reference Court 1 without a circular import.
 */
export const SPORTS_COURT_TYPE_ID = 'cc495f34-379b-41ff-92c7-c555a590ea31';
export const COURT_1_ID = 'e46c3bab-42e4-4297-9dc0-a30a3971af1f';
export const COURT_2_ID = '3dd784fb-3be2-4b24-9a4a-19e751f2b72d';
export const DEMO_PAYMENT_HOLD_MINUTES = 1;

function seedResourceTypes(): ResourceType[] {
	return [
		{
			id: PHONE_BOOTH_TYPE_ID,
			key: 'phone_booth',
			label: 'Phone booth',
			version: 1,
			fields: [
				{
					key: 'has_phone_charger',
					label: 'Has phone charger',
					type: 'boolean',
					scope: 'resource',
					required: true,
				},
			],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				cancellation: { allowedUntilMinutesBefore: 60 },
			},
			// Quick calls — the shortest slot size of the seeded types.
			availabilityConfig: { slotMinutes: 15 },
			createdAt: `2026-10-28T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: TABLE_TYPE_ID,
			key: 'table',
			label: 'Table',
			version: 1,
			fields: [],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: false, opensMinutesBefore: 0, noShowAfterMinutes: 0 },
				cancellation: { allowedUntilMinutesBefore: 0 },
			},
			availabilityConfig: { slotMinutes: 30 },
			createdAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: CONFERENCE_ROOM_TYPE_ID,
			key: 'conference_room',
			label: 'Conference room',
			version: 1,
			fields: [
				{
					key: 'primary_table',
					label: 'Primary table',
					type: 'reference',
					scope: 'resource',
					validation: { targetResourceTypeId: TABLE_TYPE_ID },
				},
			],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				cancellation: { allowedUntilMinutesBefore: 60 },
			},
			// Meetings run longer — a full hour per slot, like the sports-court/
			// company-office variety the demo's intro talks about — plus a
			// turnaround gap for the room to clear between bookings.
			availabilityConfig: { slotMinutes: 60, bufferMinutes: 15 },
			createdAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: MEETING_ROOM_TYPE_ID,
			key: 'meeting_room',
			label: 'Meeting room',
			version: 1,
			fields: [],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				cancellation: { allowedUntilMinutesBefore: 60 },
			},
			// The Dec 25 closure this demo's fixed date falls right after is now
			// an AvailabilityException scoped to Meeting Room A, not a row here
			// — see availabilityExceptionsOperations.ts's seed.
			availabilityConfig: { slotMinutes: 30 },
			createdAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: SPORTS_COURT_TYPE_ID,
			key: 'sports_court',
			label: 'Sports court',
			version: 1,
			fields: [
				{
					key: 'surface',
					label: 'Surface',
					type: 'select',
					scope: 'resource',
					options: [
						{ value: 'hard', label: 'Hard court' },
						{ value: 'clay', label: 'Clay' },
						{ value: 'grass', label: 'Grass' },
					],
				},
			],
			flowConfig: {
				confirmation: 'instant',
				checkIn: { required: true, opensMinutesBefore: 15, noShowAfterMinutes: 15 },
				// A longer cancellation notice than the other types — a court
				// held and dropped last-minute is harder to re-let than a desk.
				cancellation: { allowedUntilMinutesBefore: 120 },
				// The one seeded resource type with a payment policy (contracts/
				// openapi.yaml's payments module): a pay-to-play court booking is
				// the most natural "you pay upfront to hold the slot" story of the
				// three seeded resource types, and (checked against
				// bookingsOperations.test.ts) no existing test creates a booking
				// against this type via createBookingOp, so this doesn't change any
				// existing test's expectations.
				payment: {
					mode: 'upfront',
					amountMinor: 50000,
					per: 'booking',
					holdMinutes: DEMO_PAYMENT_HOLD_MINUTES,
					refundRules: [
						{ minutesBefore: 1440, percent: 100 },
						{ minutesBefore: 0, percent: 50 },
					],
				},
			},
			// Hour-long sessions with a turnaround gap to reset the court,
			// exactly the AvailabilityConfig contract's own example.
			availabilityConfig: { slotMinutes: 60, bufferMinutes: 15 },
			createdAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:00:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
	];
}

function seedResources(): Resource[] {
	return [
		{
			id: PHONE_BOOTH_1_ID,
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Phone Booth 1',
			status: 'active',
			customFieldValues: { has_phone_charger: true },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-0a1b-7f2c-8d3e-4c2e9f8a7b6d',
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Phone Booth 2',
			status: 'active',
			customFieldValues: { has_phone_charger: false },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-1b2c-7a3d-9e4f-5d3f0a9b8c7e',
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Phone Booth 3',
			status: 'active',
			customFieldValues: { has_phone_charger: true },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: TABLE_A_ID,
			resourceTypeId: TABLE_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Table A',
			status: 'active',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: TABLE_B_ID,
			resourceTypeId: TABLE_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Table B',
			status: 'active',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-4e5f-7d6a-9b7f-8f6b3c2d1e0a',
			resourceTypeId: CONFERENCE_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Conference Room 1',
			status: 'active',
			customFieldValues: { primary_table: TABLE_A_ID },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-5f6a-7e7b-ac8a-9a7c4d3e2f1b',
			resourceTypeId: CONFERENCE_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Conference Room 2',
			status: 'active',
			customFieldValues: { primary_table: TABLE_B_ID },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: MEETING_ROOM_A_ID,
			resourceTypeId: MEETING_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Meeting Room A',
			status: 'active',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: COURT_1_ID,
			resourceTypeId: SPORTS_COURT_TYPE_ID,
			siteId: HANOI_SITE_ID,
			label: 'Court 1',
			status: 'active',
			customFieldValues: { surface: 'hard' },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: COURT_2_ID,
			resourceTypeId: SPORTS_COURT_TYPE_ID,
			siteId: HANOI_SITE_ID,
			label: 'Court 2',
			status: 'active',
			customFieldValues: { surface: 'clay' },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
	];
}

function seedSites(): Site[] {
	return [
		{
			id: DEMO_SITE_ID,
			code: 'demo',
			name: 'Demo site',
			timezone: DEMO_SITE_TIMEZONE,
			currentOffset: currentOffsetFor(DEMO_SITE_TIMEZONE),
			address: { city: 'Ho Chi Minh City', countryCode: 'VN' },
			status: 'active',
		},
		{
			id: HANOI_SITE_ID,
			code: 'hn',
			name: 'Hà Nội',
			timezone: 'Asia/Ho_Chi_Minh',
			currentOffset: currentOffsetFor('Asia/Ho_Chi_Minh'),
			address: { city: 'Hà Nội', countryCode: 'VN' },
			status: 'active',
		},
	];
}

function seedSiteHours(): Map<string, OpeningHoursRange[]> {
	return new Map([
		[
			DEMO_SITE_ID,
			Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '06:00', closes: '23:00' })),
		],
		[
			HANOI_SITE_ID,
			Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '07:00', closes: '22:00' })),
		],
	]);
}

let resourceTypes = seedResourceTypes();
let resources = seedResources();
let sites = seedSites();
let siteHours = seedSiteHours();
let resourceHours = new Map<string, OpeningHoursRange[]>();
let archivedTypeIds = new Set<string>();
let archivedFieldKeys = new Map<string, Set<string>>();

/** Restores the seeded resource types, resources and sites. Call between tests. */
export function resetResourceTypesState(): void {
	resetExtrasState();
	resetBookingFormsState();
	archivedTypeIds = new Set();
	archivedFieldKeys = new Map();
	resourceTypes = seedResourceTypes();
	resources = seedResources();
	sites = seedSites();
	siteHours = seedSiteHours();
	resourceHours = new Map();
}

export function listSitesOp(
	query: { limit?: string | null; cursor?: string | null } = {},
): OperationResult<{ data: Site[]; nextCursor: string | null }> {
	const refreshed = sites.map((site) => ({
		...site,
		currentOffset: currentOffsetFor(site.timezone),
	}));
	return { status: 200, body: paginate(refreshed, query.limit, query.cursor) };
}

function isValidTimezone(timezone: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
		return true;
	} catch {
		return false;
	}
}

export function createSiteOp(body: CreateSiteRequest): OperationResult<unknown> {
	if (sites.some((site) => site.code === body.code)) {
		return validationFailed([{ field: 'code', message: 'Code is already used by another site.' }]);
	}
	if (!isValidTimezone(body.timezone)) {
		return validationFailed([{ field: 'timezone', message: 'Use a valid IANA timezone.' }]);
	}

	const created: Site = {
		id: uuidv7(),
		code: body.code,
		name: body.name,
		timezone: body.timezone,
		currentOffset: currentOffsetFor(body.timezone),
		address: body.address,
		status: 'active',
	};
	sites = [created, ...sites];
	// Deliberately no hours entry: a new site is unavailable for bookings until configured.
	return { status: 201, body: created };
}

export function getSiteOp(siteId: string): OperationResult<unknown> {
	const found = sites.find((site) => site.id === siteId);
	return found
		? { status: 200, body: { ...found, currentOffset: currentOffsetFor(found.timezone) } }
		: notFound('No site with that id.');
}

export function updateSiteOp(siteId: string, body: UpdateSiteRequest): OperationResult<unknown> {
	const found = sites.find((site) => site.id === siteId);
	if (!found) return notFound('No site with that id.');
	if (body.name !== undefined && body.name.trim().length === 0) {
		return validationFailed([{ field: 'name', message: 'Name cannot be empty.' }]);
	}

	const updated: Site = {
		...found,
		name: body.name ?? found.name,
		address: body.address ?? found.address,
		currentOffset: currentOffsetFor(found.timezone),
	};
	sites = sites.map((site) => (site.id === siteId ? updated : site));
	return { status: 200, body: updated };
}

function normalizedHours(weekly: OpeningHoursRange[]): OpeningHoursRange[] {
	return [...weekly].sort(
		(a, b) =>
			a.weekday - b.weekday || a.opens.localeCompare(b.opens) || a.closes.localeCompare(b.closes),
	);
}

function hoursValidationError(weekly: OpeningHoursRange[]): OperationResult<unknown> | undefined {
	const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
	for (const [index, range] of weekly.entries()) {
		if (!Number.isInteger(range.weekday) || range.weekday < 0 || range.weekday > 6) {
			return validationFailed([
				{ field: `weekly.${index}.weekday`, message: 'Weekday must be between 0 and 6.' },
			]);
		}
		if (!timePattern.test(range.opens) || !timePattern.test(range.closes)) {
			return validationFailed([
				{ field: `weekly.${index}`, message: 'Opening and closing times must use HH:mm.' },
			]);
		}
		if (range.opens >= range.closes) {
			return validationFailed([
				{ field: `weekly.${index}.closes`, message: 'Closing time must be after opening time.' },
			]);
		}
	}

	const sorted = normalizedHours(weekly);
	for (let index = 1; index < sorted.length; index += 1) {
		const previous = sorted[index - 1];
		const current = sorted[index];
		if (!previous || !current) continue;
		if (previous.weekday === current.weekday && current.opens < previous.closes) {
			return validationFailed([
				{ field: 'weekly', message: 'Opening-hour ranges on the same day cannot overlap.' },
			]);
		}
	}
	return undefined;
}

export function getSiteHoursOp(siteId: string): OperationResult<unknown> {
	if (!findSite(siteId)) return notFound('No site with that id.');
	return { status: 200, body: { weekly: siteHours.get(siteId) ?? [], inherited: false } };
}

export function setSiteHoursOp(
	siteId: string,
	body: SetOpeningHoursRequest,
): OperationResult<unknown> {
	if (!findSite(siteId)) return notFound('No site with that id.');
	const error = hoursValidationError(body.weekly);
	if (error) return error;
	const weekly = normalizedHours(body.weekly);
	siteHours.set(siteId, weekly);
	return { status: 200, body: { weekly, inherited: false } satisfies OpeningHours };
}

const SITE_BLOCKING_BOOKING_STATUSES = new Set<Booking['status']>([
	'awaiting_payment',
	'pending_approval',
	'confirmed',
	'checked_in',
]);

export function closeSiteOp(
	siteId: string,
	bookings: readonly Booking[],
	nowMs = Date.now(),
): OperationResult<unknown> {
	const found = findSite(siteId);
	if (!found) return notFound('No site with that id.');
	if (found.status === 'closed') return invalidTransition('Site is already closed.');
	const hasUpcomingOrActiveBooking = bookings.some(
		(booking) =>
			booking.siteId === siteId &&
			SITE_BLOCKING_BOOKING_STATUSES.has(booking.status) &&
			(booking.status === 'checked_in' || new Date(booking.end).getTime() > nowMs),
	);
	if (hasUpcomingOrActiveBooking) {
		return invalidTransition(
			'This site has an upcoming or in-progress booking. Resolve those bookings before closing it.',
		);
	}

	const updated: Site = { ...found, status: 'closed' };
	sites = sites.map((site) => (site.id === siteId ? updated : site));
	return { status: 200, body: updated };
}

export function reopenSiteOp(siteId: string): OperationResult<unknown> {
	const found = findSite(siteId);
	if (!found) return notFound('No site with that id.');
	if (found.status === 'active') return invalidTransition('Site is already active.');
	const updated: Site = { ...found, status: 'active' };
	sites = sites.map((site) => (site.id === siteId ? updated : site));
	return { status: 200, body: updated };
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

function staleVersion(detail: string): OperationResult<unknown> {
	return {
		status: 409,
		body: {
			type: 'about:blank',
			title: 'Stale version',
			status: 409,
			code: 'STALE_VERSION',
			detail,
		},
	};
}

export function listResourceTypesOp(
	query: { limit?: string | null; cursor?: string | null } = {},
): OperationResult<{ data: ResourceType[]; nextCursor: string | null }> {
	return {
		status: 200,
		body: paginate(
			resourceTypes.filter((type) => !archivedTypeIds.has(type.id)),
			query.limit,
			query.cursor,
		),
	};
}

export function createResourceTypeOp(body: CreateResourceTypeRequest): OperationResult<unknown> {
	if (!validBookingForm(body.bookingFormId))
		return validationFailed([{ field: 'bookingFormId', message: 'Choose a published form.' }]);
	if (resourceTypes.some((type) => type.key === body.key)) {
		return validationFailed([
			{ field: 'key', message: 'Key is already used by another resource type.' },
		]);
	}

	const definitionErrors = validateFieldEdits(
		(body.fields ?? []).filter((field) => field.type === 'multi_reference'),
		[],
		new Set(),
	);
	if (definitionErrors.length) return validationFailed(definitionErrors);

	const now = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
	const created: ResourceType = {
		id: uuidv7(),
		key: body.key,
		bookingFormId: body.bookingFormId ?? null,
		label: body.label,
		version: 1,
		fields: body.fields ?? [],
		flowConfig: body.flowConfig,
		availabilityConfig: body.availabilityConfig,
		createdAt: now,
		updatedAt: now,
	};
	resourceTypes = [created, ...resourceTypes];
	return { status: 201, body: created };
}

export function getResourceTypeOp(resourceTypeId: string): OperationResult<unknown> {
	const found = findResourceType(resourceTypeId);
	return found ? { status: 200, body: found } : notFound('No resource type with that id.');
}

export function updateResourceTypeOp(
	resourceTypeId: string,
	body: UpdateResourceTypeRequest,
): OperationResult<unknown> {
	const found = findResourceType(resourceTypeId);
	if (!found) return notFound('No resource type with that id.');
	if (
		found.version !== body.baseVersion ||
		(body.baseUpdatedAt && body.baseUpdatedAt !== found.updatedAt)
	) {
		return staleVersion('Someone else changed this resource type since you loaded it.');
	}

	if (!validBookingForm(body.bookingFormId))
		return validationFailed([{ field: 'bookingFormId', message: 'Choose a published form.' }]);
	if (body.label !== undefined && !body.label.trim())
		return validationFailed([{ field: 'label', message: 'Enter a name.' }]);
	if (body.fields) {
		if (!body.baseUpdatedAt)
			return validationFailed([
				{ field: 'baseUpdatedAt', message: 'Required when editing fields.' },
			]);
		const errors = validateFieldEdits(
			body.fields,
			found.fields,
			archivedFieldKeys.get(found.id) ?? new Set(),
		);
		if (errors.length) return validationFailed(errors);
	}
	const archived = archivedFieldKeys.get(found.id) ?? new Set<string>();
	if (body.fields)
		for (const field of found.fields)
			if (!body.fields.some((next) => next.key === field.key)) archived.add(field.key);
	archivedFieldKeys.set(found.id, archived);
	const now = new Date(Math.max(Date.now(), Date.parse(found.updatedAt) + 1)).toISOString();
	const updated: ResourceType = {
		...found,
		version: found.version + (body.flowConfig || body.availabilityConfig ? 1 : 0),
		bookingFormId: body.bookingFormId === undefined ? found.bookingFormId : body.bookingFormId,
		label: body.label ?? found.label,
		fields: body.fields ?? found.fields,
		flowConfig: body.flowConfig ?? found.flowConfig,
		availabilityConfig: body.availabilityConfig ?? found.availabilityConfig,
		updatedAt: now,
	};
	resourceTypes = resourceTypes.map((type) => (type.id === updated.id ? updated : type));
	return { status: 200, body: updated };
}

export function listResourcesOp(query: {
	resourceTypeId?: string | null;
	siteId?: string | null;
	limit?: string | null;
	cursor?: string | null;
}): OperationResult<{ data: Resource[]; nextCursor: string | null }> {
	const filtered = resources.filter(
		(resource) =>
			resource.status !== 'archived' &&
			(!query.resourceTypeId || resource.resourceTypeId === query.resourceTypeId) &&
			(!query.siteId || resource.siteId === query.siteId),
	);
	return {
		status: 200,
		body: paginate(
			filtered.map((row) => resourceFormAssignment(withServiceAssignments(row))),
			query.limit,
			query.cursor,
		),
	};
}

export function createResourceOp(body: CreateResourceRequest): OperationResult<unknown> {
	if (
		body.bookingFormMode === 'form' &&
		(!body.bookingFormId || !validBookingForm(body.bookingFormId))
	)
		return validationFailed([{ field: 'bookingFormId', message: 'Choose a published form.' }]);
	if (
		!validExtraIds(body.extraIds ?? [], body) ||
		!validExtraIds(body.excludedExtraIds ?? [], body)
	)
		return extraError('Choose services at this site.');
	if (!findResourceType(body.resourceTypeId)) {
		return notFound('No resource type with that id.');
	}
	const site = sites.find((candidate) => candidate.id === body.siteId);
	if (!site) {
		return notFound('No site with that id.');
	}
	if (site.status !== 'active') {
		return validationFailed([{ field: 'siteId', message: 'Choose an active site.' }]);
	}

	const referenceErrors = validateMultiReferenceValues(
		(findResourceType(body.resourceTypeId)?.fields ?? []).filter(
			(field) => (field.scope ?? 'resource') === 'resource',
		),
		body.customFieldValues ?? {},
	);
	if (referenceErrors.length) return validationFailed(referenceErrors);

	const now = nowInSiteOffset(currentOffsetFor(site.timezone));
	const created: Resource = {
		id: uuidv7(),
		resourceTypeId: body.resourceTypeId,
		siteId: body.siteId,
		label: body.label,
		status: 'active',
		bookingFormMode: body.bookingFormMode ?? 'inherit',
		bookingFormId: body.bookingFormMode === 'form' ? body.bookingFormId : null,
		customFieldValues: body.customFieldValues ?? {},
		extraIds: body.extraIds ?? [],
		additionalExtraIds: body.extraIds ?? [],
		excludedExtraIds: body.excludedExtraIds ?? [],
		createdAt: now,
		updatedAt: now,
	};
	resources = [created, ...resources];
	return { status: 201, body: resourceFormAssignment(withServiceAssignments(created)) };
}

export function getResourceOp(resourceId: string): OperationResult<unknown> {
	const found = resources.find(
		(resource) => resource.id === resourceId && resource.status !== 'archived',
	);
	return found
		? { status: 200, body: resourceFormAssignment(withServiceAssignments(found)) }
		: notFound('No resource with that id.');
}

export function updateResourceOp(
	resourceId: string,
	body: UpdateResourceRequest,
	bookings: readonly Booking[] = [],
): OperationResult<unknown> {
	const found = resources.find(
		(resource) => resource.id === resourceId && resource.status !== 'archived',
	);
	if (!found) return notFound('No resource with that id.');

	if (body.baseUpdatedAt && body.baseUpdatedAt !== found.updatedAt)
		return staleVersion('This resource changed. Reopen the editor.');
	const mode = body.bookingFormMode ?? found.bookingFormMode ?? 'inherit';
	const formId =
		mode === 'form'
			? body.bookingFormId === undefined
				? found.bookingFormId
				: body.bookingFormId
			: null;
	if (mode === 'form' && (!formId || !validBookingForm(formId)))
		return validationFailed([{ field: 'bookingFormId', message: 'Choose a published form.' }]);
	const moving = body.siteId !== undefined && body.siteId !== found.siteId;
	if (body.label !== undefined && !body.label.trim())
		return validationFailed([{ field: 'label', message: 'Enter a name.' }]);
	if (
		body.capacity !== undefined &&
		(!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 10000)
	)
		return validationFailed([
			{ field: 'capacity', message: 'Capacity must be between 1 and 10000.' },
		]);
	if (moving) {
		const destination = sites.find((site) => site.id === body.siteId);
		if (!destination) return notFound('No site with that id.');
		if (destination.status !== 'active')
			return validationFailed([{ field: 'siteId', message: 'Choose an active destination site.' }]);
		if (hasEquipmentService(found.id))
			return validationFailed([
				{
					field: 'siteId',
					message: 'This resource is linked to an equipment service. Reassign that service first.',
				},
			]);
		if (
			bookings.some(
				(booking) =>
					['requested', 'awaiting_payment', 'pending_approval', 'confirmed', 'checked_in'].includes(
						booking.status,
					) &&
					(booking.resourceId === found.id ||
						booking.extras?.some((extra) => extra.resourceId === found.id)) &&
					(Date.parse(booking.end) > Date.now() || booking.status === 'checked_in'),
			)
		)
			return validationFailed([
				{
					field: 'siteId',
					message: 'Settle upcoming or running bookings before moving this resource.',
				},
			]);
	}
	if (body.customFieldValues) {
		const errors = validateResourceEdits(
			findResourceType(found.resourceTypeId)?.fields ?? [],
			body.customFieldValues,
		);
		if (errors.length) return validationFailed(errors);
	}
	const target = { ...found, siteId: body.siteId ?? found.siteId };
	const extraIds =
		body.extraIds ?? (moving ? [] : (found.additionalExtraIds ?? found.extraIds ?? []));
	const excludedExtraIds = body.excludedExtraIds ?? (moving ? [] : (found.excludedExtraIds ?? []));

	if (
		!validExtraIds(extraIds, target) ||
		!validExtraIds(excludedExtraIds, { siteId: target.siteId })
	)
		return extraError('Choose services at the destination site.');

	const updated: Resource = {
		...target,
		bookingFormMode: mode,
		bookingFormId: formId,
		capacity: body.capacity ?? found.capacity,
		extraIds,
		additionalExtraIds: extraIds,
		excludedExtraIds,
		label: body.label ?? found.label,
		customFieldValues: body.customFieldValues
			? {
					...Object.fromEntries(
						Object.entries(found.customFieldValues).filter(
							([key]) =>
								!findResourceType(found.resourceTypeId)?.fields.some((field) => field.key === key),
						),
					),
					...body.customFieldValues,
				}
			: found.customFieldValues,
		updatedAt: new Date(Math.max(Date.now(), Date.parse(found.updatedAt) + 1)).toISOString(),
	};
	resources = resources.map((resource) => (resource.id === updated.id ? updated : resource));
	return { status: 200, body: resourceFormAssignment(withServiceAssignments(updated)) };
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

function moveResourceStatus(resourceId: string, to: Resource['status']): OperationResult<unknown> {
	const found = resources.find(
		(resource) => resource.id === resourceId && resource.status !== 'archived',
	);
	if (!found) return notFound('No resource with that id.');
	if (found.status === to) {
		return invalidTransition(`Resource is already ${to}.`);
	}

	const updated: Resource = {
		...found,
		status: to,
		updatedAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
	};
	resources = resources.map((resource) => (resource.id === updated.id ? updated : resource));
	return { status: 200, body: resourceFormAssignment(withServiceAssignments(updated)) };
}

/** `SetResourceMaintenanceRequest`'s `reason` isn't stored on `Resource` — no field exists for it yet, and the BE schema has no maintenance-reason column either. */
export function setResourceMaintenanceOp(
	resourceId: string,
	_body: SetResourceMaintenanceRequest,
): OperationResult<unknown> {
	return moveResourceStatus(resourceId, 'maintenance');
}

export function activateResourceOp(resourceId: string): OperationResult<unknown> {
	return moveResourceStatus(resourceId, 'active');
}

export function deactivateResourceOp(resourceId: string): OperationResult<unknown> {
	return moveResourceStatus(resourceId, 'inactive');
}

export function getResourceHoursOp(resourceId: string): OperationResult<unknown> {
	const resource = findResource(resourceId);
	if (!resource) return notFound('No resource with that id.');
	return { status: 200, body: effectiveHoursForResource(resource) };
}

export function setResourceHoursOp(
	resourceId: string,
	body: SetOpeningHoursRequest,
): OperationResult<unknown> {
	const resource = findResource(resourceId);
	if (!resource) return notFound('No resource with that id.');
	const error = hoursValidationError(body.weekly);
	if (error) return error;
	const weekly = normalizedHours(body.weekly);
	resourceHours.set(resourceId, weekly);
	return { status: 200, body: { weekly, inherited: false } satisfies OpeningHours };
}

export function deleteResourceHoursOp(resourceId: string): OperationResult<unknown> {
	const resource = findResource(resourceId);
	if (!resource) return notFound('No resource with that id.');
	resourceHours.delete(resourceId);
	return { status: 200, body: effectiveHoursForResource(resource) };
}

/** Effective weekly hours, including whether the resource currently inherits its site's set. */
export function effectiveHoursForResource(resourceOrId: Resource | string): OpeningHours {
	const resource = typeof resourceOrId === 'string' ? findResource(resourceOrId) : resourceOrId;
	if (!resource) return { weekly: [], inherited: true };
	const override = resourceHours.get(resource.id);
	return override
		? { weekly: override, inherited: false }
		: { weekly: siteHours.get(resource.siteId) ?? [], inherited: true };
}

/** True when weekly hours plus scoped extra openings cover the complete interval. */
export function isResourceOpen(
	resourceId: string,
	start: string,
	end: string,
	extraOpenings: AvailabilityException[] = [],
): boolean {
	const resource = findResource(resourceId);
	if (!resource) return false;
	const site = findSite(resource.siteId);
	if (site?.status !== 'active' || new Date(end).getTime() <= new Date(start).getTime())
		return false;
	const startLocal = localScheduleTime(start, site.timezone);
	const endLocal = localScheduleTime(end, site.timezone);
	const weekly = effectiveHoursForResource(resource).weekly;
	const cursor = new Date(`${startLocal.slice(0, 10)}T00:00:00Z`);
	while (cursor.toISOString().slice(0, 10) <= endLocal.slice(0, 10)) {
		const date = cursor.toISOString().slice(0, 10);
		const from = date === startLocal.slice(0, 10) ? clockMinutes(startLocal.slice(11)) : 0;
		const to = date === endLocal.slice(0, 10) ? clockMinutes(endLocal.slice(11)) : 1440;
		if (
			to > from &&
			!openingWindowsForDate(date, weekly, extraOpenings, site.timezone).some(
				(window) => window.startMinutes <= from && window.endMinutes >= to,
			)
		)
			return false;
		cursor.setUTCDate(cursor.getUTCDate() + 1);
	}
	return true;
}

/** Plain list for availability, which needs every live resource matching a site/type. */
export function listAllResources(): Resource[] {
	return resources;
}

/** Plain list for cross-config validation, e.g. ensuring a payment rule's matched resource types all have a price. */
export function listAllResourceTypes(): ResourceType[] {
	return resourceTypes;
}

/** Plain lookup (not wrapped in an OperationResult) for other operations that need a resource's own type/site, e.g. when creating a booking. */
export function findResource(resourceId: string): Resource | undefined {
	const resource = resources.find(
		(resource) => resource.id === resourceId && resource.status !== 'archived',
	);
	return resource ? withServiceAssignments(resource) : undefined;
}

/** Plain lookup for scheduling code that needs a site's timezone or address. */
export function findSite(siteId: string): Site | undefined {
	return sites.find((site) => site.id === siteId);
}

/** Plain lookup (not wrapped in an OperationResult) for other operations that need a resource type's live flow config, e.g. when creating a booking. */
export function findResourceType(resourceTypeId: string): ResourceType | undefined {
	return resourceTypes.find((type) => type.id === resourceTypeId && !archivedTypeIds.has(type.id));
}

export function validateFieldEdits(
	fields: FieldDefinition[],
	previous: FieldDefinition[],
	archived: Set<string>,
): FieldError[] {
	const errors: FieldError[] = [];
	const keys = new Set<string>();
	fields.forEach((field, index) => {
		const fail = (message: string) => errors.push({ field: `fields[${index}]`, message });
		if (
			!field.label.trim() ||
			!/^[a-z][a-z0-9_]{0,62}$/.test(field.key) ||
			keys.has(field.key) ||
			archived.has(field.key)
		)
			fail('Use a unique field name and a valid unused key.');
		keys.add(field.key);
		const old = previous.find((item) => item.key === field.key);
		if (
			old &&
			(field.type !== old.type ||
				(field.scope ?? 'resource') !== (old.scope ?? 'resource') ||
				field.validation?.targetResourceTypeId !== old.validation?.targetResourceTypeId ||
				JSON.stringify([...(field.validation?.targetResourceTypeIds ?? [])].sort()) !==
					JSON.stringify([...(old.validation?.targetResourceTypeIds ?? [])].sort()))
		)
			fail('Saved type, scope and reference target cannot change. Archive and add a new field.');
		if (['file', 'multi_file'].includes(field.type)) fail('File fields are not supported yet.');
		if (
			['select', 'multi_select'].includes(field.type) &&
			(!field.options?.length ||
				new Set(field.options.map((option) => option.value)).size !== field.options.length)
		)
			fail('Provide distinct options.');
		if (
			field.type === 'reference' &&
			!findResourceType(field.validation?.targetResourceTypeId ?? '')
		)
			fail('Choose a valid reference resource type.');
		if (field.type === 'multi_reference') {
			const targets = field.validation?.targetResourceTypeIds ?? [];
			if (
				!targets.length ||
				targets.length > 100 ||
				new Set(targets).size !== targets.length ||
				targets.some((id) => !findResourceType(id))
			)
				fail('Choose 1–100 distinct existing resource types.');
			if (field.validation?.targetResourceTypeId || field.options?.length)
				fail('Use allowed resource types, not text options or a single reference target.');
			if (
				(field.validation?.minItems ?? 0) < 0 ||
				(field.validation?.minItems ?? 0) > 100 ||
				(field.validation?.maxItems ?? 100) < (field.required ? 1 : 0) ||
				(field.validation?.maxItems ?? 100) > 100
			)
				fail('Selection limits must be between 0 and 100.');
		}

		for (const [min, max] of [
			[field.validation?.min, field.validation?.max],
			[field.validation?.minLength, field.validation?.maxLength],
			[field.validation?.minItems, field.validation?.maxItems],
		])
			if (min !== undefined && max !== undefined && min > max)
				fail('Minimum cannot exceed maximum.');
	});
	return errors;
}

export function validateResourceEdits(
	fields: FieldDefinition[],
	values: Record<string, unknown>,
): FieldError[] {
	const errors: FieldError[] = [];
	const active = fields.filter((field) => (field.scope ?? 'resource') === 'resource');
	for (const key of Object.keys(values))
		if (!active.some((field) => field.key === key))
			errors.push({ field: `customFieldValues.${key}`, message: 'Unknown resource field.' });
	for (const field of active) {
		const value = values[field.key];
		const fail = () =>
			errors.push({
				field: `customFieldValues.${field.key}`,
				message: `Enter a valid value for ${field.label}.`,
			});
		if (value === undefined) {
			if (field.required) fail();
			continue;
		}
		if (field.type === 'boolean') {
			if (typeof value !== 'boolean') fail();
		} else if (field.type === 'integer' || field.type === 'number') {
			if (
				typeof value !== 'number' ||
				!Number.isFinite(value) ||
				(field.type === 'integer' && !Number.isInteger(value)) ||
				(field.validation?.min !== undefined && value < field.validation.min) ||
				(field.validation?.max !== undefined && value > field.validation.max)
			)
				fail();
		} else if (field.type === 'multi_reference') {
			errors.push(...validateMultiReferenceValues([field], values));
		} else if (field.type === 'multi_select') {
			if (
				!Array.isArray(value) ||
				value.some((item) => !field.options?.some((option) => option.value === item))
			)
				fail();
		} else if (typeof value !== 'string') fail();
		else if (field.type === 'select' && !field.options?.some((option) => option.value === value))
			fail();
		else if (
			field.type === 'reference' &&
			findResource(value)?.resourceTypeId !== field.validation?.targetResourceTypeId
		)
			fail();
	}
	return errors;
}

/** Reference arrays are descriptive; validating them must not reserve equipment. */
export function validateMultiReferenceValues(
	fields: FieldDefinition[],
	values: Record<string, unknown>,
): FieldError[] {
	const errors: FieldError[] = [];
	for (const field of fields.filter((item) => item.type === 'multi_reference')) {
		const value = values[field.key];
		if (value === undefined && !field.required) continue;
		const targets = field.validation?.targetResourceTypeIds ?? [];
		if (
			!Array.isArray(value) ||
			value.length < Math.max(field.required ? 1 : 0, field.validation?.minItems ?? 0) ||
			value.length > Math.min(100, field.validation?.maxItems ?? 100) ||
			value.some(
				(id) =>
					typeof id !== 'string' ||
					!targets.includes(findResource(id.toLowerCase())?.resourceTypeId ?? ''),
			) ||
			new Set(value.map((id) => (typeof id === 'string' ? id.toLowerCase() : id))).size !==
				value.length
		)
			errors.push({
				field: `customFieldValues.${field.key}`,
				message: `Choose distinct resources of the allowed types for ${field.label}, within its selection limits.`,
			});
	}
	return errors;
}

/** Soft deletion retains historical records and never cancels bookings. */
export function deleteResourceOp(
	resourceId: string,
	bookings: readonly Booking[] = [],
): OperationResult<unknown> {
	const resource = findResource(resourceId);
	if (!resource) return notFound('No resource with that id.');
	if (
		bookings.some(
			(booking) =>
				['requested', 'awaiting_payment', 'pending_approval', 'confirmed', 'checked_in'].includes(
					booking.status,
				) &&
				(booking.resourceId === resourceId ||
					booking.extras?.some((extra) => extra.resourceId === resourceId)) &&
				(Date.parse(booking.end) > Date.now() || booking.status === 'checked_in'),
		)
	) {
		return invalidTransition(
			'This resource has upcoming or running bookings. Settle them before deleting it.',
		);
	}
	if (hasEquipmentService(resourceId))
		return invalidTransition("Reassign this resource's equipment services before deleting it.");
	resources = resources.map((row) =>
		row.id === resourceId
			? { ...row, status: 'archived', updatedAt: new Date().toISOString() }
			: row,
	);
	return { status: 204, body: undefined };
}

export function deleteResourceTypeOp(resourceTypeId: string): OperationResult<unknown> {
	if (!findResourceType(resourceTypeId)) return notFound('No resource type with that id.');
	if (resources.some((row) => row.resourceTypeId === resourceTypeId && row.status !== 'archived'))
		return invalidTransition("Delete this type's resources at all sites first.");
	archivedTypeIds.add(resourceTypeId);
	return { status: 204, body: undefined };
}

export function bulkResourceActionOp(
	body: BulkResourceActionRequest,
	bookings: readonly Booking[] = [],
): OperationResult<unknown> {
	if (
		!['activate', 'deactivate', 'delete', 'assign_form'].includes(body.action) ||
		!Array.isArray(body.resourceIds) ||
		!body.resourceIds.length ||
		body.resourceIds.length > 100 ||
		new Set(body.resourceIds.map((id) => (typeof id === 'string' ? id.toLowerCase() : id))).size !==
			body.resourceIds.length ||
		body.resourceIds.some(
			(id) =>
				typeof id !== 'string' ||
				!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
		)
	) {
		return validationFailed([
			{ field: 'resourceIds', message: 'Choose an action and 1–100 distinct resource ids.' },
		]);
	}
	const results: BulkResourceActionResult[] = body.resourceIds.map((id) => {
		const resourceId = id.toLowerCase();
		const resource = findResource(resourceId);
		if (!resource)
			return {
				resourceId,
				outcome: 'failed',
				code: 'NOT_FOUND',
				message: 'No resource with that id.',
			};
		if (
			(body.action === 'activate' && resource.status === 'active') ||
			(body.action === 'deactivate' && resource.status === 'inactive')
		)
			return { resourceId, outcome: 'unchanged' };
		const result =
			body.action === 'assign_form'
				? body.bookingFormMode
					? updateResourceOp(resourceId, {
							bookingFormMode: body.bookingFormMode,
							bookingFormId: body.bookingFormId,
						})
					: validationFailed([{ field: 'bookingFormMode', message: 'Choose an assignment mode.' }])
				: body.action === 'delete'
					? deleteResourceOp(resourceId, bookings)
					: body.action === 'activate'
						? activateResourceOp(resourceId)
						: deactivateResourceOp(resourceId);
		if (result.status < 300) return { resourceId, outcome: 'updated' };
		const error = result.body as { code: string; detail: string };
		return { resourceId, outcome: 'failed', code: error.code, message: error.detail };
	});
	return { status: 200, body: { results } };
}

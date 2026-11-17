import type {
	Booking,
	CreateResourceRequest,
	CreateResourceTypeRequest,
	CreateSiteRequest,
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
import { currentOffsetFor, nowInSiteOffset } from '../timezone';
import { uuidv7 } from '../uuid';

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

/** Restores the seeded resource types, resources and sites. Call between tests. */
export function resetResourceTypesState(): void {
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
	return { status: 200, body: paginate(resourceTypes, query.limit, query.cursor) };
}

export function createResourceTypeOp(body: CreateResourceTypeRequest): OperationResult<unknown> {
	if (resourceTypes.some((type) => type.key === body.key)) {
		return validationFailed([
			{ field: 'key', message: 'Key is already used by another resource type.' },
		]);
	}

	const now = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
	const created: ResourceType = {
		id: uuidv7(),
		key: body.key,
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
	const found = resourceTypes.find((type) => type.id === resourceTypeId);
	return found ? { status: 200, body: found } : notFound('No resource type with that id.');
}

export function updateResourceTypeOp(
	resourceTypeId: string,
	body: UpdateResourceTypeRequest,
): OperationResult<unknown> {
	const found = resourceTypes.find((type) => type.id === resourceTypeId);
	if (!found) return notFound('No resource type with that id.');
	if (found.version !== body.baseVersion) {
		return staleVersion('Someone else changed this resource type since you loaded it.');
	}

	const now = nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET);
	const updated: ResourceType = {
		...found,
		version: found.version + 1,
		flowConfig: body.flowConfig,
		availabilityConfig: body.availabilityConfig,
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
			(!query.resourceTypeId || resource.resourceTypeId === query.resourceTypeId) &&
			(!query.siteId || resource.siteId === query.siteId),
	);
	return { status: 200, body: paginate(filtered, query.limit, query.cursor) };
}

export function createResourceOp(body: CreateResourceRequest): OperationResult<unknown> {
	if (!resourceTypes.some((type) => type.id === body.resourceTypeId)) {
		return notFound('No resource type with that id.');
	}
	const site = sites.find((candidate) => candidate.id === body.siteId);
	if (!site) {
		return notFound('No site with that id.');
	}
	if (site.status !== 'active') {
		return validationFailed([{ field: 'siteId', message: 'Choose an active site.' }]);
	}

	const now = nowInSiteOffset(currentOffsetFor(site.timezone));
	const created: Resource = {
		id: uuidv7(),
		resourceTypeId: body.resourceTypeId,
		siteId: body.siteId,
		label: body.label,
		status: 'active',
		customFieldValues: body.customFieldValues ?? {},
		createdAt: now,
		updatedAt: now,
	};
	resources = [created, ...resources];
	return { status: 201, body: created };
}

export function getResourceOp(resourceId: string): OperationResult<unknown> {
	const found = resources.find((resource) => resource.id === resourceId);
	return found ? { status: 200, body: found } : notFound('No resource with that id.');
}

export function updateResourceOp(
	resourceId: string,
	body: UpdateResourceRequest,
): OperationResult<unknown> {
	const found = resources.find((resource) => resource.id === resourceId);
	if (!found) return notFound('No resource with that id.');

	const updated: Resource = {
		...found,
		label: body.label ?? found.label,
		customFieldValues: body.customFieldValues ?? found.customFieldValues,
		updatedAt: nowInSiteOffset(DEMO_SITE_TIMEZONE_OFFSET),
	};
	resources = resources.map((resource) => (resource.id === updated.id ? updated : resource));
	return { status: 200, body: updated };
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
	const found = resources.find((resource) => resource.id === resourceId);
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
	return { status: 200, body: updated };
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

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function localWeekdayAndTime(instant: string, timezone: string): { weekday: number; time: string } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: timezone,
		weekday: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
	}).formatToParts(new Date(instant));
	const weekdayName = parts.find((part) => part.type === 'weekday')?.value ?? 'Mon';
	const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
	const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
	return { weekday: WEEKDAY_NAMES.indexOf(weekdayName), time: `${hour}:${minute}` };
}

/** True when the complete booking interval falls inside one effective weekly range. */
export function isResourceOpen(resourceId: string, start: string, end: string): boolean {
	const resource = findResource(resourceId);
	if (!resource) return false;
	const site = findSite(resource.siteId);
	if (site?.status !== 'active') return false;
	const startLocal = localWeekdayAndTime(start, site.timezone);
	const endLocal = localWeekdayAndTime(end, site.timezone);
	if (
		startLocal.weekday !== endLocal.weekday ||
		new Date(end).getTime() <= new Date(start).getTime()
	) {
		return false;
	}
	return effectiveHoursForResource(resource).weekly.some(
		(range) =>
			range.weekday === startLocal.weekday &&
			range.opens <= startLocal.time &&
			endLocal.time <= range.closes,
	);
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
	return resources.find((resource) => resource.id === resourceId);
}

/** Plain lookup for scheduling code that needs a site's timezone or address. */
export function findSite(siteId: string): Site | undefined {
	return sites.find((site) => site.id === siteId);
}

/** Plain lookup (not wrapped in an OperationResult) for other operations that need a resource type's live flow config, e.g. when creating a booking. */
export function findResourceType(resourceTypeId: string): ResourceType | undefined {
	return resourceTypes.find((type) => type.id === resourceTypeId);
}

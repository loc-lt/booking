import type {
	CreateResourceRequest,
	CreateResourceTypeRequest,
	FieldError,
	Resource,
	ResourceType,
	Site,
	UpdateResourceTypeRequest,
} from '../generated/models';

/**
 * Transport-agnostic resource type/resource operations: the same demo "backend"
 * logic used by the in-browser MSW scenario (resourceTypesStore.ts, for solo
 * dev and tests) and by the shared mock server (mock-server/, so console and
 * member see each other's data). Kept framework-free so both can call it.
 */

export interface OperationResult<T> {
	status: number;
	body: T;
}

/** Shared with bookingsOperations.ts and rulesOperations.ts, which both need the same demo site. */
export const DEMO_SITE_ID = '0193f4c2-8b4c-7d4f-9f3b-2a0c7d6e5f4b';
/**
 * This site's real timezone offset — the single source every seed timestamp
 * below is written in, and what `getSiteOp` returns to the frontend, so the
 * console and member apps always agree on how to read/write a time instead
 * of each guessing (or hardcoding) a timezone of their own. Changing this to
 * e.g. "-05:00" is all a US-based deployment of this same demo would need.
 */
export const DEMO_SITE_TIMEZONE_OFFSET = '+07:00';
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
 * The "sports court" of docs/demo-plan.md's intro ("a co-working space, a
 * company office and a sports court running on the same core") — phone
 * booth/table cover co-working, conference/meeting room cover the company
 * office, this covers the third. Exported (like MEETING_ROOM_* above) so
 * bookingsOperations.ts's dynamic-time seeded booking can reference Court 1
 * without a circular import.
 */
export const SPORTS_COURT_TYPE_ID = 'cc495f34-379b-41ff-92c7-c555a590ea31';
export const COURT_1_ID = 'e46c3bab-42e4-4297-9dc0-a30a3971af1f';
export const COURT_2_ID = '3dd784fb-3be2-4b24-9a4a-19e751f2b72d';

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
			// Closed for the holiday that falls right after this demo's fixed
			// date — pick 2026-12-25 in the date picker to see it in action.
			availabilityConfig: {
				slotMinutes: 30,
				blackoutDates: [{ label: 'Christmas Day', startDate: '2026-12-25', endDate: '2026-12-25' }],
			},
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
			customFieldValues: { has_phone_charger: true },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-0a1b-7f2c-8d3e-4c2e9f8a7b6d',
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Phone Booth 2',
			customFieldValues: { has_phone_charger: false },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-1b2c-7a3d-9e4f-5d3f0a9b8c7e',
			resourceTypeId: PHONE_BOOTH_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Phone Booth 3',
			customFieldValues: { has_phone_charger: true },
			createdAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-28T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: TABLE_A_ID,
			resourceTypeId: TABLE_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Table A',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: TABLE_B_ID,
			resourceTypeId: TABLE_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Table B',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-4e5f-7d6a-9b7f-8f6b3c2d1e0a',
			resourceTypeId: CONFERENCE_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Conference Room 1',
			customFieldValues: { primary_table: TABLE_A_ID },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: '0193f4c3-5f6a-7e7b-ac8a-9a7c4d3e2f1b',
			resourceTypeId: CONFERENCE_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Conference Room 2',
			customFieldValues: { primary_table: TABLE_B_ID },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: MEETING_ROOM_A_ID,
			resourceTypeId: MEETING_ROOM_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Meeting Room A',
			customFieldValues: {},
			createdAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:05:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: COURT_1_ID,
			resourceTypeId: SPORTS_COURT_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Court 1',
			customFieldValues: { surface: 'hard' },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
		{
			id: COURT_2_ID,
			resourceTypeId: SPORTS_COURT_TYPE_ID,
			siteId: DEMO_SITE_ID,
			label: 'Court 2',
			customFieldValues: { surface: 'clay' },
			createdAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
			updatedAt: `2026-10-30T09:10:00${DEMO_SITE_TIMEZONE_OFFSET}`,
		},
	];
}

function seedSites(): Site[] {
	return [{ id: DEMO_SITE_ID, label: 'Demo site', timezoneOffset: DEMO_SITE_TIMEZONE_OFFSET }];
}

let resourceTypes = seedResourceTypes();
let resources = seedResources();
let sites = seedSites();

/** Restores the seeded resource types, resources and sites. Call between tests. */
export function resetResourceTypesState(): void {
	resourceTypes = seedResourceTypes();
	resources = seedResources();
	sites = seedSites();
}

export function getSiteOp(siteId: string): OperationResult<unknown> {
	const found = sites.find((site) => site.id === siteId);
	return found ? { status: 200, body: found } : notFound('No site with that id.');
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

export function listResourceTypesOp(): OperationResult<{ data: ResourceType[]; nextCursor: null }> {
	return { status: 200, body: { data: resourceTypes, nextCursor: null } };
}

export function createResourceTypeOp(body: CreateResourceTypeRequest): OperationResult<unknown> {
	if (resourceTypes.some((type) => type.key === body.key)) {
		return validationFailed([
			{ field: 'key', message: 'Key is already used by another resource type.' },
		]);
	}

	const now = new Date().toISOString();
	const created: ResourceType = {
		id: crypto.randomUUID(),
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

	const now = new Date().toISOString();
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
}): OperationResult<{ data: Resource[]; nextCursor: null }> {
	const filtered = resources.filter(
		(resource) =>
			(!query.resourceTypeId || resource.resourceTypeId === query.resourceTypeId) &&
			(!query.siteId || resource.siteId === query.siteId),
	);
	return { status: 200, body: { data: filtered, nextCursor: null } };
}

export function createResourceOp(body: CreateResourceRequest): OperationResult<unknown> {
	if (!resourceTypes.some((type) => type.id === body.resourceTypeId)) {
		return notFound('No resource type with that id.');
	}

	const now = new Date().toISOString();
	const created: Resource = {
		id: crypto.randomUUID(),
		resourceTypeId: body.resourceTypeId,
		siteId: body.siteId,
		label: body.label,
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

/** Plain lookup (not wrapped in an OperationResult) for other operations that need a resource's own type/site, e.g. when creating a booking. */
export function findResource(resourceId: string): Resource | undefined {
	return resources.find((resource) => resource.id === resourceId);
}

/** Plain lookup (not wrapped in an OperationResult) for other operations that need a resource type's live flow config, e.g. when creating a booking. */
export function findResourceType(resourceTypeId: string): ResourceType | undefined {
	return resourceTypes.find((type) => type.id === resourceTypeId);
}

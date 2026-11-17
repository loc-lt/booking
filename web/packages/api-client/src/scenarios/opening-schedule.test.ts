import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	AvailabilityResponse,
	Booking,
	CreateAvailabilityExceptionRequest,
	CreateAvailabilityExceptionResponse,
	Resource,
} from '../generated/models';
import {
	createAvailabilityExceptionOp,
	deleteAvailabilityExceptionOp,
	resetAvailabilityExceptionsState,
} from './availabilityExceptionsOperations';
import {
	createBookingOp,
	getBookingOp,
	resetBookingsState,
	searchAvailabilityOp,
} from './bookingsOperations';
import {
	closeSiteOp,
	createResourceOp,
	DEMO_SITE_ID,
	deleteResourceHoursOp,
	findResource,
	HANOI_SITE_ID,
	MEETING_ROOM_A_ID,
	MEETING_ROOM_TYPE_ID,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	setResourceHoursOp,
	setSiteHoursOp,
} from './resourceTypesOperations';
import { resetRulesState } from './rulesOperations';

const DATE = '2026-12-20';
const at = (time: string) => `${DATE}T${time}:00+07:00`;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2026-11-17T00:00:00Z'));
	resetResourceTypesState();
	resetAvailabilityExceptionsState();
	resetBookingsState();
	resetRulesState();
	setSiteHoursOp(DEMO_SITE_ID, { weekly: [] });
	setSiteHoursOp(HANOI_SITE_ID, { weekly: [] });
});
afterEach(() => vi.useRealTimers());

function exception(overrides: Partial<CreateAvailabilityExceptionRequest> = {}) {
	const result = createAvailabilityExceptionOp(
		{
			resourceId: MEETING_ROOM_A_ID,
			kind: 'open',
			start: at('10:00'),
			end: at('12:00'),
			...overrides,
		},
		[],
	);
	expect(result.status).toBe(201);
	return (result.body as CreateAvailabilityExceptionResponse).exception;
}

function availableStarts(resourceId = MEETING_ROOM_A_ID) {
	const resource = findResource(resourceId);
	if (!resource) throw new Error(`Missing test resource ${resourceId}`);
	const result = searchAvailabilityOp({
		resourceId,
		resourceTypeId: resource.resourceTypeId,
		siteId: resource.siteId,
		date: DATE,
	});
	expect(result.status).toBe(200);
	return (result.body as AvailabilityResponse).slots
		.filter((slot) => slot.resourceIds.includes(resourceId))
		.map((slot) => slot.start);
}

function book(start: string, end: string, key = 'new-booking') {
	return createBookingOp({ resourceId: MEETING_ROOM_A_ID, start, end, customFieldValues: {} }, key);
}

describe('extra openings in availability and booking operations', () => {
	it('opens search and booking, then restores closure on removal without changing an existing booking', () => {
		expect(availableStarts()).toEqual([]);
		expect(book(at('10:00'), at('10:30'), 'closed').body).toMatchObject({ code: 'BOOKING_DENIED' });
		const open = exception();
		expect(availableStarts()).toEqual(['10:00', '10:30', '11:00', '11:30'].map(at));
		const created = book(at('10:00'), at('10:30'));
		expect(created.status).toBe(201);
		const saved = created.body as Booking;
		expect(deleteAvailabilityExceptionOp(open.id).status).toBe(204);
		expect(availableStarts()).toEqual([]);
		expect(book(at('11:00'), at('11:30'), 'removed').body).toMatchObject({
			code: 'BOOKING_DENIED',
		});
		expect(getBookingOp(saved.id).body).toEqual(saved);
	});

	it('keeps a blackout unavailable while allowing a booking exactly at its end', () => {
		exception();
		exception({ kind: 'block', start: at('10:30'), end: at('11:00'), note: 'Maintenance' });
		expect(availableStarts()).toEqual(['10:00', '11:00', '11:30'].map(at));
		expect(book(at('10:30'), at('11:00'), 'blocked').body).toMatchObject({ code: 'SLOT_TAKEN' });
		expect(book(at('11:00'), at('11:30'), 'boundary').status).toBe(201);
	});

	it('accepts a booking across adjacent weekly and extra hours but rejects an uncovered gap', () => {
		setSiteHoursOp(DEMO_SITE_ID, { weekly: [{ weekday: 6, opens: '09:00', closes: '10:00' }] });
		exception({ end: at('11:00') });
		exception({ start: at('11:15') });
		expect(availableStarts()).toContain(at('09:30'));
		expect(book(at('09:30'), at('10:30'), 'continuous').status).toBe(201);
		expect(book(at('10:30'), at('11:30'), 'gap').body).toMatchObject({ code: 'BOOKING_DENIED' });
	});

	it('applies resource hours instead of inherited site hours, including an empty override', () => {
		setSiteHoursOp(DEMO_SITE_ID, { weekly: [{ weekday: 6, opens: '09:00', closes: '10:00' }] });
		expect(availableStarts()).toEqual(['09:00', '09:30'].map(at));
		setResourceHoursOp(MEETING_ROOM_A_ID, { weekly: [] });
		expect(availableStarts()).toEqual([]);
		exception({ start: at('14:00'), end: at('15:00') });
		expect(availableStarts()).toEqual(['14:00', '14:30'].map(at));
		deleteResourceHoursOp(MEETING_ROOM_A_ID);
		expect(availableStarts()).toEqual(['09:00', '09:30', '14:00', '14:30'].map(at));
	});

	it.each(['site', 'site_resource_type', 'resource'] as const)(
		'honors the %s opening scope without opening another site',
		(scope) => {
			const sibling = createResourceOp({
				siteId: DEMO_SITE_ID,
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				label: 'Same site room',
			}).body as Resource;
			const other = createResourceOp({
				siteId: HANOI_SITE_ID,
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				label: 'Other site room',
			}).body as Resource;
			exception(
				scope === 'resource'
					? {}
					: {
							resourceId: undefined,
							siteId: DEMO_SITE_ID,
							...(scope === 'site_resource_type' ? { resourceTypeId: MEETING_ROOM_TYPE_ID } : {}),
						},
			);
			expect(availableStarts()).toHaveLength(4);
			expect(availableStarts(sibling.id).length > 0).toBe(scope !== 'resource');
			expect(availableStarts(PHONE_BOOTH_1_ID).length > 0).toBe(scope === 'site');
			expect(availableStarts(other.id)).toEqual([]);
			expect(book(at('10:00'), at('10:30')).status).toBe(201);
		},
	);

	it('allows an extra-opening slot ending at next-day midnight', () => {
		const midnight = '2026-12-21T00:00:00+07:00';
		exception({ start: at('23:00'), end: midnight });
		expect(availableStarts()).toEqual(['23:00', '23:30'].map(at));
		expect(book(at('23:30'), midnight).status).toBe(201);
	});

	it('does not reopen a site whose lifecycle status is closed', () => {
		exception();
		expect(closeSiteOp(DEMO_SITE_ID, []).status).toBe(200);
		expect(availableStarts()).toEqual([]);
		expect(book(at('10:00'), at('10:30')).body).toMatchObject({ code: 'BOOKING_DENIED' });
	});
});

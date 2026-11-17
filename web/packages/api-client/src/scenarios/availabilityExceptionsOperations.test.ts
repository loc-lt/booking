import { beforeEach, describe, expect, it } from 'vitest';
import {
	createAvailabilityExceptionOp,
	exceptionsCovering,
	resetAvailabilityExceptionsState,
} from './availabilityExceptionsOperations';
import {
	DEMO_SITE_ID,
	HANOI_SITE_ID,
	MEETING_ROOM_TYPE_ID,
	PHONE_BOOTH_TYPE_ID,
} from './resourceTypesOperations';

const RANGE = {
	start: '2026-12-16T10:00:00+07:00',
	end: '2026-12-16T11:00:00+07:00',
};

beforeEach(() => {
	resetAvailabilityExceptionsState();
});

describe('site-plus-resource-type availability exceptions', () => {
	it('applies only to the selected resource type within the selected site', () => {
		const result = createAvailabilityExceptionOp(
			{
				kind: 'block',
				note: 'Meeting rooms closed',
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				siteId: DEMO_SITE_ID,
				...RANGE,
			},
			[],
		);

		expect(result.status).toBe(201);
		expect(
			exceptionsCovering({
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				siteId: DEMO_SITE_ID,
				...RANGE,
			}),
		).toHaveLength(1);
		expect(
			exceptionsCovering({
				resourceTypeId: PHONE_BOOTH_TYPE_ID,
				siteId: DEMO_SITE_ID,
				...RANGE,
			}),
		).toHaveLength(0);
		expect(
			exceptionsCovering({
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				siteId: HANOI_SITE_ID,
				...RANGE,
			}),
		).toHaveLength(0);
	});

	it('rejects a tenant-wide resource-type scope without a site', () => {
		const result = createAvailabilityExceptionOp(
			{
				kind: 'block',
				resourceTypeId: MEETING_ROOM_TYPE_ID,
				...RANGE,
			},
			[],
		);

		expect(result.status).toBe(422);
	});
});

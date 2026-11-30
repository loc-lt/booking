import { beforeEach, expect, it } from 'vitest';
import type { Booking, BookingForm, Resource } from '../generated/models';
import {
	deleteBookingFormOp,
	getResourceBookingFormOp,
	listBookingFormsOp,
	publishBookingFormOp,
	saveBookingFormOp,
} from './bookingFormsOperations';
import { createBookingOp, resetBookingsState } from './bookingsOperations';
import {
	bulkResourceActionOp,
	findResource,
	findResourceType,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});
function published() {
	const form = saveBookingFormOp({
		name: 'Visitor details',
		fields: [{ key: 'purpose', label: 'Purpose', type: 'text', required: true }],
	}).body as BookingForm;
	return publishBookingFormOp(form.id, { baseVersion: form.version }).body as BookingForm;
}
it('keeps drafts separate and snapshots answers against the published version', () => {
	const form = published();
	expect(
		bulkResourceActionOp({
			action: 'assign_form',
			resourceIds: [PHONE_BOOTH_1_ID],
			bookingFormMode: 'form',
			bookingFormId: form.id,
		}).status,
	).toBe(200);
	const resolved = getResourceBookingFormOp(PHONE_BOOTH_1_ID).body as { versionId: string };
	const payload = {
		resourceId: PHONE_BOOTH_1_ID,
		start: '2026-12-22T09:00:00+07:00',
		end: '2026-12-22T09:30:00+07:00',
		expectedFormVersionId: resolved.versionId,
		customFieldValues: { purpose: 'Meeting' },
	};
	expect(createBookingOp({ ...payload, customFieldValues: {} }, 'missing').status).toBe(422);
	const booking = createBookingOp(payload, 'booking').body as Booking;
	expect(booking.formSnapshot?.fields[0]?.label).toBe('Purpose');
	const saved = saveBookingFormOp(
		{
			name: 'Updated',
			fields: [
				{ ...form.fields[0], key: 'purpose', type: 'text', label: 'New purpose', required: false },
			],
			baseVersion: form.version,
		},
		form.id,
	).body as BookingForm;
	expect(getResourceBookingFormOp(PHONE_BOOTH_1_ID).body).toMatchObject({
		name: 'Visitor details',
	});
	expect(publishBookingFormOp(form.id, { baseVersion: saved.version }).status).toBe(200);
	expect(
		createBookingOp(
			{ ...payload, start: '2026-12-22T10:00:00+07:00', end: '2026-12-22T10:30:00+07:00' },
			'stale',
		).status,
	).toBe(409);
	expect(booking.formSnapshot?.fields[0]?.label).toBe('Purpose');
	expect(deleteBookingFormOp(form.id).status).toBe(422);
});
it('supports no form, inheritance and migrating seeded booking questions', () => {
	const type = findResourceType(findResource(PHONE_BOOTH_1_ID)?.resourceTypeId ?? '');
	if (!type) throw new Error('Missing test resource type');
	type.fields.push({ key: 'visit_reason', label: 'Reason', type: 'text', scope: 'booking' });
	expect(listBookingFormsOp().body.data.length).toBeGreaterThan(0);
	const room = findResource(PHONE_BOOTH_1_ID) as Resource;
	const inherited = getResourceBookingFormOp(room.id).body;
	const form = published();
	bulkResourceActionOp({
		action: 'assign_form',
		resourceIds: [room.id],
		bookingFormMode: 'form',
		bookingFormId: form.id,
	});
	expect(getResourceBookingFormOp(room.id).body).toMatchObject({
		formId: form.id,
		origin: 'resource',
	});
	bulkResourceActionOp({ action: 'assign_form', resourceIds: [room.id], bookingFormMode: 'none' });
	expect(getResourceBookingFormOp(room.id).body).toMatchObject({ fields: [], formId: null });
	expect(deleteBookingFormOp(form.id).status).toBe(204);
	bulkResourceActionOp({
		action: 'assign_form',
		resourceIds: [room.id],
		bookingFormMode: 'inherit',
	});
	expect(getResourceBookingFormOp(room.id).body).toEqual(inherited);
});

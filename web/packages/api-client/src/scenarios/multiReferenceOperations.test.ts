import { beforeEach, expect, it } from 'vitest';
import type { FieldDefinition, Resource, ResourceType } from '../generated/models';
import { createBookingOp, resetBookingsState } from './bookingsOperations';
import {
	createResourceOp,
	createResourceTypeOp,
	DEMO_SITE_ID,
	findResource,
	findResourceType,
	PHONE_BOOTH_1_ID,
	resetResourceTypesState,
	updateResourceOp,
	updateResourceTypeOp,
} from './resourceTypesOperations';

beforeEach(() => {
	resetResourceTypesState();
	resetBookingsState();
});

function setup(scope: 'resource' | 'booking' = 'resource') {
	const original = findResourceType(
		findResource(PHONE_BOOTH_1_ID)?.resourceTypeId ?? '',
	) as ResourceType;
	function type(key: string, fields: FieldDefinition[] = []) {
		return createResourceTypeOp({
			key,
			label: key,
			flowConfig: original.flowConfig,
			availabilityConfig: original.availabilityConfig,
			fields,
		});
	}
	const projectorType = type('projector').body as ResourceType;
	const tvType = type('tv').body as ResourceType;
	function resource(resourceTypeId: string, values = {}) {
		return createResourceOp({
			resourceTypeId,
			siteId: DEMO_SITE_ID,
			label: 'Equipment',
			customFieldValues: values,
		});
	}
	const projector = resource(projectorType.id).body as Resource;
	const tv = resource(tvType.id).body as Resource;
	const field: FieldDefinition = {
		key: 'amenities',
		label: 'Amenities',
		type: 'multi_reference',
		scope,
		required: true,
		validation: { targetResourceTypeIds: [projectorType.id, tvType.id], maxItems: 2 },
	};
	const roomType = type('room', [field]).body as ResourceType;
	return { type, resource, field, roomType, projector, tv };
}

it('creates and edits references across types while rejecting invalid values', () => {
	const { resource, roomType, projector, tv } = setup();
	const room = resource(roomType.id, { amenities: [projector.id, tv.id] }).body as Resource;
	expect(room.customFieldValues).toEqual({ amenities: [projector.id, tv.id] });
	expect(updateResourceOp(room.id, { customFieldValues: { amenities: [tv.id] } })).toMatchObject({
		status: 200,
		body: { customFieldValues: { amenities: [tv.id] } },
	});
	for (const amenities of [
		[],
		[projector.id, projector.id],
		[projector.id, projector.id.toUpperCase()],
		[room.id],
		['missing'],
		projector.id,
		[projector.id, tv.id, room.id],
	]) {
		expect(resource(roomType.id, { amenities }).status).toBe(422);
		expect(updateResourceOp(room.id, { customFieldValues: { amenities } }).status).toBe(422);
	}
});

it('validates definitions and preserves saved allowed types', () => {
	const { type, field, roomType } = setup();
	for (const validation of [
		{},
		{ targetResourceTypeIds: [] },
		{ targetResourceTypeIds: ['missing'] },
		{ ...field.validation, maxItems: 101 },
		{ ...field.validation, maxItems: 0 },
		{
			...field.validation,
			targetResourceTypeIds: [
				field.validation?.targetResourceTypeIds?.[0] ?? '',
				field.validation?.targetResourceTypeIds?.[0] ?? '',
			],
		},
	]) {
		expect(type('invalid', [{ ...field, validation }]).status).toBe(422);
	}
	const edit = updateResourceTypeOp(roomType.id, {
		baseVersion: roomType.version,
		baseUpdatedAt: roomType.updatedAt,
		fields: [
			{
				...field,
				label: 'Equipment',
				validation: {
					...field.validation,
					targetResourceTypeIds: [...(field.validation?.targetResourceTypeIds ?? [])].reverse(),
				},
			},
		],
	});
	expect(edit.status).toBe(200);
	const updated = edit.body as ResourceType;
	expect(
		updateResourceTypeOp(roomType.id, {
			baseVersion: updated.version,
			baseUpdatedAt: updated.updatedAt,
			fields: [
				{
					...field,
					validation: {
						targetResourceTypeIds: field.validation?.targetResourceTypeIds?.slice(0, 1),
					},
				},
			],
		}).status,
	).toBe(422);
});

it('validates booking references without reserving equipment', () => {
	const { resource, roomType, projector, tv } = setup('booking');
	const room = resource(roomType.id).body as Resource;
	const times = { start: '2026-12-22T09:00:00+07:00', end: '2026-12-22T09:30:00+07:00' };
	expect(createBookingOp({ ...times, resourceId: projector.id }, 'equipment').status).toBe(201);
	expect(
		createBookingOp(
			{ ...times, resourceId: room.id, customFieldValues: { amenities: [room.id] } },
			'invalid',
		).status,
	).toBe(422);
	expect(
		createBookingOp(
			{ ...times, resourceId: room.id, customFieldValues: { amenities: [projector.id, tv.id] } },
			'room',
		).status,
	).toBe(201);
});

import type {
	BookingExtra,
	Extra,
	ExtraInput,
	ExtraSelection,
	Resource,
	ResourceTypeServices,
	SetResourceTypeServicesRequest,
} from '../generated/models';
import { uuidv7 } from '../uuid';
import {
	findResource,
	findResourceType,
	findSite,
	type OperationResult,
	paginate,
} from './resourceTypesOperations';

let extras: Extra[] = [];
let defaults = new Map<string, ResourceTypeServices>();
export function resetExtrasState() {
	extras = [];
	defaults = new Map();
}
export function listExtrasOp(
	params: { limit?: string | null; cursor?: string | null } = {},
): OperationResult<unknown> {
	return { status: 200, body: paginate(extras, params.limit, params.cursor) };
}
export function extraError(message: string): OperationResult<unknown> {
	return {
		status: 422,
		body: { code: 'VALIDATION_FAILED', errors: [{ field: 'extras', message }] },
	};
}
export function saveExtraOp(body: ExtraInput, id?: string): OperationResult<unknown> {
	const old = id ? extras.find((extra) => extra.id === id) : undefined;
	if (id && !old) return { status: 404, body: { code: 'NOT_FOUND' } };
	if (
		!findSite(body.siteId) ||
		!body.name?.trim() ||
		!['resource', 'service', 'item'].includes(body.kind) ||
		!Number.isInteger(body.unitPriceMinor) ||
		body.unitPriceMinor < 0 ||
		body.unitPriceMinor > 1e12 ||
		!Number.isInteger(body.maxQuantity) ||
		body.maxQuantity < 1 ||
		body.maxQuantity > 1000 ||
		typeof body.active !== 'boolean'
	)
		return extraError('Enter a name, valid price and quantity at an existing site.');
	if (old && old.siteId !== body.siteId) return extraError('An existing extra cannot move sites.');
	const target = body.resourceId ? findResource(body.resourceId) : undefined;
	if (
		body.kind === 'resource'
			? !target ||
				target.siteId !== body.siteId ||
				body.maxQuantity !== 1 ||
				!['exclusive', undefined].includes(findResourceType(target.resourceTypeId)?.bookingMode)
			: !!body.resourceId
	)
		return extraError('Resource extras require one resource at the same site.');
	const row: Extra = { ...body, name: body.name.trim(), id: id ?? uuidv7(), currency: 'VND' };
	extras = [row, ...extras.filter((extra) => extra.id !== row.id)];
	return { status: id ? 200 : 201, body: row };
}
export function validExtraIds(ids: string[], resource: { id?: string; siteId: string }) {
	return (
		ids.length <= 100 &&
		new Set(ids).size === ids.length &&
		ids.every((id) =>
			extras.some(
				(extra) =>
					extra.id === id &&
					extra.siteId === resource.siteId &&
					(!resource.id || extra.resourceId !== resource.id),
			),
		)
	);
}
export function resolveExtras(
	resource: Resource | undefined,
	selections: ExtraSelection[],
): BookingExtra[] | undefined {
	const seen = new Set<string>();
	const targets = new Set([resource?.id]);
	const result: BookingExtra[] = [];
	for (const selection of selections) {
		const extra = extras.find((extra) => extra.id === selection.extraId);
		if (
			!resource ||
			!extra?.active ||
			!resource.extraIds?.includes(extra.id) ||
			extra.siteId !== resource.siteId ||
			seen.has(extra.id) ||
			!Number.isInteger(selection.quantity) ||
			selection.quantity < 1 ||
			selection.quantity > extra.maxQuantity
		)
			return undefined;
		if (extra.resourceId) {
			if (targets.has(extra.resourceId) || selection.quantity !== 1) return undefined;
			targets.add(extra.resourceId);
		}
		seen.add(extra.id);
		result.push({
			extraId: extra.id,
			name: extra.name,
			kind: extra.kind,
			resourceId: extra.resourceId,
			quantity: selection.quantity,
			unitPriceMinor: extra.unitPriceMinor,
			amountMinor: selection.quantity * extra.unitPriceMinor,
			currency: extra.currency,
		});
	}
	return result;
}

export function getResourceTypeServicesOp(
	resourceTypeId: string,
	siteId: string,
): OperationResult<unknown> {
	if (!findResourceType(resourceTypeId) || !findSite(siteId))
		return { status: 404, body: { code: 'NOT_FOUND' } };
	return {
		status: 200,
		body: defaults.get(`${resourceTypeId}/${siteId}`) ?? { extraIds: [], version: 0 },
	};
}

export function setResourceTypeServicesOp(
	resourceTypeId: string,
	siteId: string,
	body: SetResourceTypeServicesRequest,
): OperationResult<unknown> {
	const current = getResourceTypeServicesOp(resourceTypeId, siteId);
	if (current.status !== 200) return current;
	if (
		!Number.isInteger(body.baseVersion) ||
		body.baseVersion < 0 ||
		!Array.isArray(body.extraIds) ||
		!validExtraIds(body.extraIds, { siteId })
	)
		return extraError('Choose services at this site and a valid version.');
	if ((current.body as ResourceTypeServices).version !== body.baseVersion)
		return { status: 409, body: { code: 'STALE_VERSION' } };
	const updated = { extraIds: [...body.extraIds], version: body.baseVersion + 1 };
	defaults.set(`${resourceTypeId}/${siteId}`, updated);
	return { status: 200, body: updated };
}

export function withServiceAssignments(resource: Resource): Resource {
	const applicable = (id: string) =>
		extras.some(
			(extra) =>
				extra.id === id &&
				extra.siteId === resource.siteId &&
				(!resource.id || extra.resourceId !== resource.id),
		);
	const inheritedExtraIds = (
		defaults.get(`${resource.resourceTypeId}/${resource.siteId}`)?.extraIds ?? []
	).filter(applicable);
	const additionalExtraIds = resource.additionalExtraIds ?? resource.extraIds ?? [];
	const excludedExtraIds = resource.excludedExtraIds ?? [];
	const extraIds = [...new Set([...inheritedExtraIds, ...additionalExtraIds])].filter(
		(id) => !excludedExtraIds.includes(id) && applicable(id),
	);
	return { ...resource, extraIds, additionalExtraIds, excludedExtraIds, inheritedExtraIds };
}

export function hasEquipmentService(resourceId: string): boolean {
	return extras.some((extra) => extra.resourceId === resourceId);
}

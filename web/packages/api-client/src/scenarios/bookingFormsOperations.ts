import type {
	BookingForm,
	BookingFormInput,
	CreateBookingRequest,
	ResolvedBookingForm,
	Resource,
	UpdateBookingFormRequest,
} from '../generated/models';
import { uuidv7 } from '../uuid';
import {
	findResource,
	findResourceType,
	listAllResources,
	listAllResourceTypes,
	type OperationResult,
	paginate,
	validateFieldEdits,
	validateResourceEdits,
} from './resourceTypesOperations';

let forms: BookingForm[] = [];
let versions = new Map<string, ResolvedBookingForm>();
let archivedKeys = new Map<string, Set<string>>();
let migrated = false;
export function resetBookingFormsState() {
	forms = [];
	versions = new Map();
	archivedKeys = new Map();
	migrated = false;
}
export function formProblem(
	status: number,
	code: string,
	detail: string,
): OperationResult<unknown> {
	return { status, body: { type: 'about:blank', title: code, status, code, detail } };
}
function ensureMigrated() {
	if (migrated) return;
	migrated = true;
	for (const type of listAllResourceTypes()) {
		const fields = type.fields.filter((f) => f.scope === 'booking');
		if (!fields.length) continue;
		const result = saveBookingFormOp({ name: `${type.label} booking form`, fields });
		if (result.status !== 201) continue;
		const form = result.body as BookingForm;
		publishBookingFormOp(form.id, { baseVersion: form.version });
		type.bookingFormId = form.id;
		type.fields = type.fields.filter((f) => f.scope !== 'booking');
	}
}
function assignmentCount(id: string) {
	return (
		listAllResourceTypes().filter((t) => t.bookingFormId === id).length +
		listAllResources().filter(
			(r) => r.status !== 'archived' && r.bookingFormMode === 'form' && r.bookingFormId === id,
		).length
	);
}
function presented(form: BookingForm): BookingForm {
	return { ...structuredClone(form), assignmentCount: assignmentCount(form.id) };
}
export function listBookingFormsOp(query: { limit?: string | null; cursor?: string | null } = {}) {
	ensureMigrated();
	return { status: 200, body: paginate(forms.map(presented), query.limit, query.cursor) };
}
export function getBookingFormOp(id: string): OperationResult<unknown> {
	ensureMigrated();
	const form = forms.find((f) => f.id === id);
	return form
		? { status: 200, body: presented(form) }
		: formProblem(404, 'NOT_FOUND', 'No form with this id.');
}
export function saveBookingFormOp(
	data: BookingFormInput | UpdateBookingFormRequest,
	id?: string,
): OperationResult<unknown> {
	const old = id ? forms.find((f) => f.id === id) : undefined;
	if (id && !old) return formProblem(404, 'NOT_FOUND', 'No form with this id.');
	if (old && (!('baseVersion' in data) || data.baseVersion !== old.version))
		return formProblem(409, 'STALE_VERSION', 'This form changed. Reopen it.');
	if (
		!data.name?.trim() ||
		data.name.length > 200 ||
		!Array.isArray(data.fields) ||
		data.fields.length > 100
	)
		return formProblem(422, 'VALIDATION_FAILED', 'Enter a name and up to 100 questions.');
	if (data.fields.some((f) => f.scope && f.scope !== 'booking'))
		return formProblem(422, 'VALIDATION_FAILED', 'Forms only contain booking questions.');
	const fields = data.fields.map((f) => ({ ...f, scope: 'booking' as const }));
	const errors = validateFieldEdits(
		fields,
		old?.publishedFields ?? [],
		archivedKeys.get(id ?? '') ?? new Set(),
	);
	if (errors.length)
		return { status: 422, body: { code: 'VALIDATION_FAILED', status: 422, errors } };
	const now = new Date().toISOString();
	const form: BookingForm = {
		...data,
		fields,
		id: id ?? uuidv7(),
		version: (old?.version ?? 0) + 1,
		publishedVersion: old?.publishedVersion ?? null,
		publishedFields: old?.publishedFields ?? [],
		hasUnpublishedChanges: true,
		assignmentCount: 0,
		createdAt: old?.createdAt ?? now,
		updatedAt: now,
	};
	const published = versions.get(form.id);
	form.hasUnpublishedChanges =
		!published ||
		JSON.stringify([form.name, form.description ?? '', form.fields]) !==
			JSON.stringify([published.name, published.description, published.fields]);
	forms = old ? forms.map((f) => (f.id === id ? form : f)) : [form, ...forms];
	return { status: old ? 200 : 201, body: presented(form) };
}
export function publishBookingFormOp(
	id: string,
	data: { baseVersion: number },
): OperationResult<unknown> {
	const form = forms.find((f) => f.id === id);
	if (!form) return formProblem(404, 'NOT_FOUND', 'No form with this id.');
	if (data.baseVersion !== form.version)
		return formProblem(409, 'STALE_VERSION', 'This form changed. Reopen it.');
	const keys = archivedKeys.get(id) ?? new Set<string>();
	for (const field of form.publishedFields)
		if (!form.fields.some((f) => f.key === field.key)) keys.add(field.key);
	archivedKeys.set(id, keys);
	form.publishedVersion = (form.publishedVersion ?? 0) + 1;
	form.version++;
	form.publishedFields = structuredClone(form.fields);
	form.hasUnpublishedChanges = false;
	form.updatedAt = new Date().toISOString();
	versions.set(id, {
		formId: id,
		versionId: uuidv7(),
		version: form.publishedVersion,
		name: form.name,
		description: form.description ?? '',
		fields: structuredClone(form.fields),
		origin: 'snapshot',
	});
	return { status: 200, body: presented(form) };
}
export function deleteBookingFormOp(id: string): OperationResult<unknown> {
	if (!forms.some((f) => f.id === id))
		return formProblem(404, 'NOT_FOUND', 'No form with this id.');
	if (assignmentCount(id))
		return formProblem(
			422,
			'VALIDATION_FAILED',
			'This form is assigned. Change assignments before deleting it.',
		);
	forms = forms.filter((f) => f.id !== id);
	return { status: 204, body: undefined };
}
export function validBookingForm(id?: string | null) {
	return !id || forms.some((f) => f.id === id && f.publishedVersion !== null);
}
export function resourceFormAssignment(resource: Resource) {
	return {
		...resource,
		bookingFormMode: resource.bookingFormMode ?? 'inherit',
		bookingFormId: resource.bookingFormId ?? null,
		effectiveBookingFormId:
			resource.bookingFormMode === 'none'
				? null
				: resource.bookingFormMode === 'form'
					? (resource.bookingFormId ?? null)
					: (findResourceType(resource.resourceTypeId)?.bookingFormId ?? null),
	};
}
export function resolveBookingForm(resource: Resource | undefined): ResolvedBookingForm {
	const empty: ResolvedBookingForm = {
		formId: null,
		versionId: null,
		version: 0,
		name: '',
		description: '',
		fields: [],
		origin: 'none',
	};
	if (!resource || resource.bookingFormMode === 'none') return empty;
	const type = findResourceType(resource.resourceTypeId);
	const id = resource.bookingFormMode === 'form' ? resource.bookingFormId : type?.bookingFormId;
	const published = id ? versions.get(id) : undefined;
	if (published)
		return {
			...structuredClone(published),
			origin: resource.bookingFormMode === 'form' ? 'resource' : 'type',
		};
	const fields = type?.fields.filter((f) => f.scope === 'booking') ?? [];
	return { ...empty, fields: structuredClone(fields), origin: fields.length ? 'legacy' : 'none' };
}
export function getResourceBookingFormOp(id: string): OperationResult<unknown> {
	ensureMigrated();
	const resource = findResource(id);
	return resource
		? { status: 200, body: resolveBookingForm(resource) }
		: formProblem(404, 'NOT_FOUND', 'No resource with this id.');
}
export function validateBookingFormRequest(
	body: CreateBookingRequest,
): OperationResult<unknown> | null {
	const form = resolveBookingForm(findResource(body.resourceId));
	if ('expectedFormVersionId' in body && body.expectedFormVersionId !== form.versionId)
		return formProblem(409, 'STALE_VERSION', 'The booking form changed. Reload the questions.');
	// Legacy callers retain the demo's historical validation behavior.
	if (form.formId || 'expectedFormVersionId' in body) {
		const errors = validateResourceEdits(
			form.fields.map((f) => ({ ...f, scope: 'resource' })),
			body.customFieldValues ?? {},
		);
		if (errors.length)
			return { status: 422, body: { code: 'VALIDATION_FAILED', status: 422, errors } };
	}
	return null;
}

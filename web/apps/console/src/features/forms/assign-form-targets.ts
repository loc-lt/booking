import {
	ApiError,
	type BulkResourceActionRequest,
	type BulkResourceActionResponse,
	type ResourceType,
	type UpdateResourceTypeRequest,
} from '@booking-core/api-client';
import { runResourceBatches } from '../scope-workspace/run-resource-batches';

export interface AssignmentResult {
	kind: 'type' | 'resource';
	id: string;
	error?: string;
}

/** Type edits retain concurrency tokens; resource updates use bounded bulk requests. */
export async function assignFormTargets({
	formId,
	types,
	resourceIds,
	updateType,
	updateResources,
	onProgress,
}: {
	formId: string;
	types: readonly ResourceType[];
	resourceIds: string[];
	updateType: (args: {
		resourceTypeId: string;
		data: UpdateResourceTypeRequest;
	}) => Promise<unknown>;
	updateResources: (data: BulkResourceActionRequest) => Promise<BulkResourceActionResponse>;
	onProgress: (completed: number) => void;
}): Promise<AssignmentResult[]> {
	const results: AssignmentResult[] = [];
	for (const [index, type] of types.entries()) {
		try {
			await updateType({
				resourceTypeId: type.id,
				data: { bookingFormId: formId, baseVersion: type.version, baseUpdatedAt: type.updatedAt },
			});
			results.push({ kind: 'type', id: type.id });
		} catch (error) {
			const code = error instanceof ApiError ? error.code : undefined;
			results.push({
				kind: 'type',
				id: type.id,
				error:
					code === 'STALE_VERSION'
						? 'Changed since loading. The list has been refreshed; review and retry.'
						: code === 'FORBIDDEN'
							? 'You do not have permission to manage this resource type.'
							: code === 'NOT_FOUND'
								? 'This resource type or form is no longer available.'
								: 'Could not confirm the assignment. Review the refreshed list before retrying.',
			});
			if (!code || code === 'FORBIDDEN' || (error instanceof ApiError && error.status >= 500)) {
				const message = 'Not processed because the previous request failed.';
				return [
					...results,
					...types
						.slice(index + 1)
						.map((t) => ({ kind: 'type' as const, id: t.id, error: message })),
					...resourceIds.map((id) => ({ kind: 'resource' as const, id, error: message })),
				];
			}
		}
		onProgress(index + 1);
	}
	const resourceResults = await runResourceBatches(
		'assign_form',
		resourceIds,
		(data) => updateResources({ ...data, bookingFormMode: 'form', bookingFormId: formId }),
		(completed) => onProgress(types.length + completed),
	);
	return [
		...results,
		...resourceResults.map((result) => ({
			kind: 'resource' as const,
			id: result.resourceId,
			error:
				result.outcome === 'failed'
					? result.message || 'Could not assign this resource.'
					: undefined,
		})),
	];
}

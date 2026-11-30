import {
	ApiError,
	type BulkResourceActionRequest,
	type BulkResourceActionResponse,
	type BulkResourceActionResult,
} from '@booking-core/api-client';

/** Bound request sizes and stop scheduling new batches if transport/auth fails. */
export async function runResourceBatches(
	action: BulkResourceActionRequest['action'],
	resourceIds: string[],
	invoke: (data: BulkResourceActionRequest) => Promise<BulkResourceActionResponse>,
	onProgress: (completed: number) => void,
): Promise<BulkResourceActionResult[]> {
	const results: BulkResourceActionResult[] = [];
	for (let offset = 0; offset < resourceIds.length; offset += 100) {
		const batch = resourceIds.slice(offset, offset + 100);
		try {
			const response = await invoke({ action, resourceIds: batch });
			results.push(...response.results);
			onProgress(offset + batch.length);
		} catch (error) {
			const message =
				error instanceof ApiError && error.code === 'FORBIDDEN'
					? 'You do not have permission to manage these resources.'
					: 'Could not confirm the result. Refresh the list before trying again.';
			results.push(
				...resourceIds.slice(offset).map((resourceId, index) => ({
					resourceId,
					outcome: 'failed' as const,
					code: index < batch.length ? 'REQUEST_FAILED' : 'NOT_PROCESSED',
					message:
						index < batch.length ? message : 'Not processed because the previous request failed.',
				})),
			);
			break;
		}
	}
	return results;
}

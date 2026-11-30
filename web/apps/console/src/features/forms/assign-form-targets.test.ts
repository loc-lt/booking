import {
	ApiError,
	type BulkResourceActionRequest,
	type ResourceType,
} from '@booking-core/api-client';
import { expect, it, vi } from 'vitest';
import { assignFormTargets } from './assign-form-targets';

const types = [
	{ id: 'rooms', version: 4, updatedAt: '2026-11-21T10:00:00Z' },
	{ id: 'desks', version: 2, updatedAt: '2026-11-20T10:00:00Z' },
] as ResourceType[];
const success = async (data: BulkResourceActionRequest) => ({
	results: data.resourceIds.map((resourceId) => ({ resourceId, outcome: 'updated' as const })),
});

it('assigns type defaults with concurrency tokens and batches explicit resource overrides', async () => {
	const updateType = vi.fn().mockResolvedValue({});
	const updateResources = vi.fn(success);
	const progress = vi.fn();
	const resourceIds = Array.from({ length: 205 }, (_, i) => `resource-${i}`);
	const results = await assignFormTargets({
		formId: 'form',
		types,
		resourceIds,
		updateType,
		updateResources,
		onProgress: progress,
	});
	expect(updateType.mock.calls).toEqual(
		types.map((type) => [
			{
				resourceTypeId: type.id,
				data: {
					bookingFormId: 'form',
					baseVersion: type.version,
					baseUpdatedAt: type.updatedAt,
				},
			},
		]),
	);
	expect(updateResources.mock.calls.map(([data]) => data.resourceIds.length)).toEqual([
		100, 100, 5,
	]);
	for (const [data] of updateResources.mock.calls)
		expect(data).toMatchObject({
			action: 'assign_form',
			bookingFormMode: 'form',
			bookingFormId: 'form',
		});
	expect(results).toHaveLength(207);
	expect(results.every((result) => !result.error)).toBe(true);
	expect(progress).toHaveBeenLastCalledWith(207);
});

it('preserves individual failures while allowing other targets to succeed', async () => {
	const updateType = vi
		.fn()
		.mockRejectedValueOnce(new ApiError(409, 'STALE_VERSION', {}))
		.mockResolvedValueOnce({});
	const updateResources = vi.fn(async () => ({
		results: [
			{ resourceId: 'good', outcome: 'unchanged' as const },
			{ resourceId: 'bad', outcome: 'failed' as const, message: 'Access denied.' },
		],
	}));
	const results = await assignFormTargets({
		formId: 'form',
		types,
		resourceIds: ['good', 'bad'],
		updateType,
		updateResources,
		onProgress: vi.fn(),
	});
	expect(results.filter((r) => r.error)).toEqual([
		{ kind: 'type', id: 'rooms', error: expect.stringContaining('Changed since loading') },
		{ kind: 'resource', id: 'bad', error: 'Access denied.' },
	]);
	expect(results.filter((r) => !r.error).map((r) => r.id)).toEqual(['desks', 'good']);
});

it('stops scheduling assignments after a permission or transport failure', async () => {
	for (const error of [new ApiError(403, 'FORBIDDEN', {}), new Error('Disconnected')]) {
		const updateType = vi.fn().mockRejectedValue(error);
		const updateResources = vi.fn(success);
		const results = await assignFormTargets({
			formId: 'form',
			types,
			resourceIds: ['resource'],
			updateType,
			updateResources,
			onProgress: vi.fn(),
		});
		expect(updateType).toHaveBeenCalledTimes(1);
		expect(updateResources).not.toHaveBeenCalled();
		expect(results).toHaveLength(3);
		expect(results.every((r) => r.error)).toBe(true);
		expect(results[1]?.error).toContain('Not processed');
	}
});

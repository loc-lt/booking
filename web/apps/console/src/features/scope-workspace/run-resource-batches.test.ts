import type { BulkResourceActionRequest } from '@booking-core/api-client';
import { expect, it, vi } from 'vitest';
import { runResourceBatches } from './run-resource-batches';

it('processes large selections in bounded batches and preserves individual failures', async () => {
	const ids = Array.from({ length: 205 }, (_, i) => String(i));
	const invoke = vi.fn(async (data: BulkResourceActionRequest) => ({
		results: data.resourceIds.map((resourceId) => ({
			resourceId,
			outcome: resourceId === '101' ? ('failed' as const) : ('updated' as const),
		})),
	}));
	const progress = vi.fn();
	const result = await runResourceBatches('delete', ids, invoke, progress);
	expect(invoke.mock.calls.map(([data]) => data.resourceIds.length)).toEqual([100, 100, 5]);
	expect(result.map((row) => row.resourceId)).toEqual(ids);
	expect(result.filter((row) => row.outcome === 'failed')).toEqual([
		{ resourceId: '101', outcome: 'failed' },
	]);
	expect(progress.mock.calls.map(([completed]) => completed)).toEqual([100, 200, 205]);
});
it('stops on a request failure and distinguishes unconfirmed from unprocessed resources', async () => {
	const ids = Array.from({ length: 205 }, (_, i) => String(i));
	const invoke = vi.fn(async (data: BulkResourceActionRequest) => {
		if (data.resourceIds[0] === '100') throw new Error('Disconnected');
		return {
			results: data.resourceIds.map((resourceId) => ({ resourceId, outcome: 'updated' as const })),
		};
	});
	const result = await runResourceBatches('deactivate', ids, invoke, () => {});
	expect(invoke).toHaveBeenCalledTimes(2);
	expect(result.filter((row) => row.outcome === 'updated')).toHaveLength(100);
	expect(result.filter((row) => row.code === 'REQUEST_FAILED')).toHaveLength(100);
	expect(result.filter((row) => row.code === 'NOT_PROCESSED')).toHaveLength(5);
});

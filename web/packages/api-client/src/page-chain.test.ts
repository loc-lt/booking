import { expect, it } from 'vitest';
import { resolvePageChain } from './page-chain';

const state = (data: number[], nextCursor: string | null) => ({
	data: { data, nextCursor },
	isPending: false,
});
it('follows changed cursors after deletion without including overlapping stale pages', () => {
	const result = resolvePageChain(
		[undefined, 'old'],
		[state([4, 3], 'new'), state([3, 2], null)],
		20,
	);
	expect(result.items).toEqual([4, 3]);
	expect(result.cursors).toEqual([undefined, 'new']);
	expect(result.isPending).toBe(true);
	const complete = resolvePageChain(
		[undefined, 'new'],
		[state([4, 3], 'new'), state([2, 1], null)],
		20,
	);
	expect(complete.items).toEqual([4, 3, 2, 1]);
	expect(complete.isComplete).toBe(true);
});
it('drops later pages when bulk deletion leaves only one page', () => {
	const result = resolvePageChain([undefined, 'old'], [state([1], null), state([2, 1], null)], 20);
	expect(result.items).toEqual([1]);
	expect(result.cursors).toEqual([undefined]);
	expect(result.isComplete).toBe(true);
});
it('discloses paging limits, errors and repeated cursors', () => {
	expect(resolvePageChain([undefined], [state([1], 'next')], 1)).toMatchObject({
		isComplete: false,
		isPending: false,
	});
	expect(
		resolvePageChain([undefined], [{ isPending: false, errorCode: 'FORBIDDEN' }], 20),
	).toMatchObject({ isComplete: false, errorCode: 'FORBIDDEN' });
	expect(
		resolvePageChain([undefined, 'repeat'], [state([1], 'repeat'), state([2], 'repeat')], 20),
	).toMatchObject({ isComplete: false, isPending: false, items: [1, 2] });
});

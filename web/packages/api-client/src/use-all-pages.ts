import {
	type QueryKey,
	type UseQueryOptions,
	type UseQueryResult,
	useQueries,
} from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from './client';
import { resolvePageChain } from './page-chain';

export interface Page<T> {
	data: T[];
	nextCursor: string | null;
}

export interface Feed<T> {
	items: readonly T[];
	isPending: boolean;
	errorCode?: string;
	/** False when `MAX_PAGES` stopped paging early; the UI must disclose the truncation. */
	isComplete: boolean;
}

/** 100 is the contract's maximum, so this is the fewest requests possible. */
export const PAGE_LIMIT = 100;

/**
 * Without a cap, a backend bug that always returns a `nextCursor` turns this
 * hook into an infinite request loop. 20 pages = 2000 rows, well past the
 * hundreds this screen is designed for.
 */
export const MAX_PAGES = 20;

/**
 * Orval's generated query-options factories drive `useQueries` instead of a
 * hand-written `queryFn`, so keys stay generated and
 * `invalidateQueries({ queryKey: getList…QueryKey() })` matches every page by
 * prefix (docs/frontend.md).
 *
 * shortcut: `queryOptionsFor` must be stable in its *parameters* for the
 * component's lifetime (only `cursor` may vary) — changing a filter would
 * leave the previous list's cursors in state. Upgrade to a `resetKey`
 * parameter if a filtered call site appears.
 */
export function useAllPages<T, TError = unknown>(
	queryOptionsFor: (
		cursor: string | undefined,
	) => UseQueryOptions<Page<T>, TError, Page<T>> & { queryKey: QueryKey },
): Feed<T> {
	const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
	const combine = useCallback(
		(results: UseQueryResult<Page<T>, unknown>[]) =>
			resolvePageChain(
				cursors,
				results.map((result) => ({
					data: result.data,
					isPending: result.isPending,
					errorCode: errorCodeOf(result.error),
				})),
				MAX_PAGES,
			),
		[cursors],
	);
	const combined = useQueries({
		queries: cursors.map((cursor) => queryOptionsFor(cursor)),
		combine,
	});
	useEffect(() => {
		setCursors((previous) =>
			previous.length === combined.cursors.length &&
			previous.every((cursor, index) => cursor === combined.cursors[index])
				? previous
				: combined.cursors,
		);
	}, [combined.cursors]);
	return {
		items: combined.items,
		isPending: combined.isPending,
		errorCode: combined.errorCode,
		isComplete: combined.isComplete,
	};
}

export function errorCodeOf(error: unknown): string | undefined {
	if (error == null) return undefined;
	return error instanceof ApiError ? error.code : 'UNKNOWN_ERROR';
}

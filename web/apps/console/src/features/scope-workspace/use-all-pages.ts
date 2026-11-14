import { ApiError } from '@booking-core/api-client';
import {
	type QueryKey,
	type UseQueryOptions,
	type UseQueryResult,
	useQueries,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';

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

function combinePages<T, TError>(results: UseQueryResult<Page<T>, TError>[]) {
	return {
		items: results.flatMap((result) => result.data?.data ?? []),
		anyPending: results.some((result) => result.isPending),
		errorCode: errorCodeOf(results.find((result) => result.error)?.error),
		lastNextCursor: results.at(-1)?.data?.nextCursor ?? null,
	};
}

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
	// `combine` keeps `items` referentially stable across unrelated re-renders
	// (structural sharing), so downstream `useMemo`s keyed on it actually hold.
	const combined = useQueries({
		queries: cursors.map((cursor) => queryOptionsFor(cursor)),
		combine: combinePages,
	});
	const { lastNextCursor } = combined;

	useEffect(() => {
		if (!lastNextCursor) return;
		setCursors((prev) =>
			prev.includes(lastNextCursor) || prev.length >= MAX_PAGES ? prev : [...prev, lastNextCursor],
		);
	}, [lastNextCursor]);

	return {
		items: combined.items,
		isPending: combined.anyPending || Boolean(lastNextCursor && cursors.length < MAX_PAGES),
		errorCode: combined.errorCode,
		isComplete: lastNextCursor === null,
	};
}

export function errorCodeOf(error: unknown): string | undefined {
	if (error == null) return undefined;
	return error instanceof ApiError ? error.code : 'UNKNOWN_ERROR';
}

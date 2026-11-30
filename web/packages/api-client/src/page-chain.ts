export interface CursorPage<T> {
	data: T[];
	nextCursor: string | null;
}
export interface CursorPageState<T> {
	data?: CursorPage<T>;
	isPending: boolean;
	errorCode?: string;
}

/** Follow current nextCursor links, ignoring obsolete cached pages after deletions. */
export function resolvePageChain<T>(
	cursors: (string | undefined)[],
	results: CursorPageState<T>[],
	maxPages: number,
) {
	const chain: (string | undefined)[] = [];
	const items: T[] = [];
	let cursor: string | undefined;
	let isPending = false;
	let isComplete = false;
	let errorCode: string | undefined;
	while (chain.length < maxPages) {
		chain.push(cursor);
		const result = results[cursors.indexOf(cursor)];
		if (!result || result.isPending) {
			isPending = true;
			break;
		}
		if (result.errorCode) {
			errorCode = result.errorCode;
			break;
		}
		if (!result.data) {
			errorCode = 'UNKNOWN_ERROR';
			break;
		}
		items.push(...result.data.data);
		const next = result.data.nextCursor;
		if (next === null) {
			isComplete = true;
			break;
		}
		if (chain.includes(next)) break;
		cursor = next;
	}
	return { cursors: chain, items, isPending, isComplete, errorCode };
}

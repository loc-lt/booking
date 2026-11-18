import { describe, expect, it } from 'vitest';
import { getColumnSort, getNextSorts } from './data-table';
import { SortOrder, type SortParam } from './types';

describe('getColumnSort', () => {
	it('finds the sort param matching a column key', () => {
		const sorts: SortParam[] = [{ sortBy: 'name', sortOrder: SortOrder.Asc }];
		expect(getColumnSort(sorts, 'name')).toEqual({ sortBy: 'name', sortOrder: SortOrder.Asc });
	});

	it('returns undefined when the column is not sorted', () => {
		expect(getColumnSort([], 'name')).toBeUndefined();
	});
});

describe('getNextSorts', () => {
	it('adds an ascending sort for a column with no current sort', () => {
		expect(getNextSorts([], 'name')).toEqual([{ sortBy: 'name', sortOrder: SortOrder.Asc }]);
	});

	it('cycles ascending to descending', () => {
		const sorts: SortParam[] = [{ sortBy: 'name', sortOrder: SortOrder.Asc }];
		expect(getNextSorts(sorts, 'name')).toEqual([{ sortBy: 'name', sortOrder: SortOrder.Desc }]);
	});

	it('cycles descending back to unsorted (removed)', () => {
		const sorts: SortParam[] = [{ sortBy: 'name', sortOrder: SortOrder.Desc }];
		expect(getNextSorts(sorts, 'name')).toEqual([]);
	});

	it('leaves other columns untouched when cycling one column', () => {
		const sorts: SortParam[] = [
			{ sortBy: 'name', sortOrder: SortOrder.Asc },
			{ sortBy: 'date', sortOrder: SortOrder.Desc },
		];
		expect(getNextSorts(sorts, 'name')).toEqual([
			{ sortBy: 'name', sortOrder: SortOrder.Desc },
			{ sortBy: 'date', sortOrder: SortOrder.Desc },
		]);
	});

	it('adds a new column sort alongside an existing one, for multi-column sort', () => {
		const sorts: SortParam[] = [{ sortBy: 'name', sortOrder: SortOrder.Asc }];
		expect(getNextSorts(sorts, 'date')).toEqual([
			{ sortBy: 'name', sortOrder: SortOrder.Asc },
			{ sortBy: 'date', sortOrder: SortOrder.Asc },
		]);
	});
});

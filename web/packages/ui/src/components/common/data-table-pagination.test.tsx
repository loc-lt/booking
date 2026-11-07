// Renders DataTable (rather than testing a pure function) because the page
// number input's clamping logic lives in PageNumberInput, an unexported
// sub-component — this is the only way to exercise it. Assertions only check
// which page onPageChange was called with, never layout or styling.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';
import '@testing-library/jest-dom/vitest';

type Row = { id: string; name: string };

function renderTable(onPageChange: (page: number) => void, currentPage = 2) {
	return render(
		<DataTable<Row>
			columns={[{ id: 'name', header: 'Name', cell: (row) => row.name }]}
			data={[{ id: '1', name: 'Alice' }]}
			emptyLabel='No rows'
			getRowId={(row) => row.id}
			pagination={{
				currentPage,
				firstLabel: 'First',
				goToPageLabel: 'Go to page',
				lastLabel: 'Last',
				nextLabel: 'Next',
				onPageChange,
				onPageSizeChange: vi.fn(),
				pageLabel: (page, total) => `Page ${page} of ${total}`,
				pageSize: 10,
				pageSizeLabel: 'Rows per page',
				previousLabel: 'Previous',
				totalItems: 50,
				totalPages: 5,
			}}
		/>,
	);
}

describe('DataTable pagination: page number input', () => {
	it('clamps a typed page number above the last page down to totalPages', async () => {
		const user = userEvent.setup();
		const onPageChange = vi.fn();
		renderTable(onPageChange);

		const input = screen.getByLabelText('Go to page');
		await user.clear(input);
		await user.type(input, '99{Enter}');

		expect(onPageChange).toHaveBeenCalledWith(5);
	});

	it('reverts to the current page and does not call onPageChange for invalid input', async () => {
		const user = userEvent.setup();
		const onPageChange = vi.fn();
		renderTable(onPageChange);

		const input = screen.getByLabelText('Go to page');
		await user.clear(input);
		await user.type(input, 'abc{Enter}');

		expect(onPageChange).not.toHaveBeenCalled();
		expect(input).toHaveValue('2');
	});

	it('navigates to a valid typed page', async () => {
		const user = userEvent.setup();
		const onPageChange = vi.fn();
		renderTable(onPageChange);

		const input = screen.getByLabelText('Go to page');
		await user.clear(input);
		await user.type(input, '4{Enter}');

		expect(onPageChange).toHaveBeenCalledWith(4);
	});
});

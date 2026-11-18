import type { AvailabilityException } from '@booking-core/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BookingCreatePanel } from './booking-create-panel';

const PARTIAL_BLACKOUT: AvailabilityException = {
	id: 'blackout-1',
	resourceId: 'resource-1',
	kind: 'block',
	start: '2026-12-15T14:30:00+07:00',
	end: '2026-12-15T15:30:00+07:00',
	note: 'Maintenance',
	createdAt: '2026-11-01T09:00:00+07:00',
};

describe('BookingCreatePanel blackout validation', () => {
	it('shows an error and does not submit a manually entered overlapping range', () => {
		// The overlap check lives in the panel's submit flow, so this test renders
		// the component while leaving visual details to Storybook.
		const onSubmit = vi.fn();

		render(
			<BookingCreatePanel
				blackoutDates={[PARTIAL_BLACKOUT]}
				bookingsByDay={new Map()}
				fields={[]}
				initialRange={{
					start: '2026-12-15T14:00:00+07:00',
					end: '2026-12-15T15:00:00+07:00',
				}}
				onRangeChange={() => {}}
				onSubmit={onSubmit}
				onValuesChange={() => {}}
				siteOffset='+07:00'
				values={{}}
			/>,
		);

		fireEvent.click(screen.getByRole('button', { name: 'Book' }));

		expect(screen.getByText('This time is unavailable: Maintenance')).toBeInTheDocument();
		expect(onSubmit).not.toHaveBeenCalled();
	});
});

// Submission is component-owned: render only to verify the callback and denial,
// without asserting layout, classes, or the date/time picker's implementation.
describe('BookingCreatePanel opening schedule validation', () => {
	const extraOpening: AvailabilityException = {
		...PARTIAL_BLACKOUT,
		id: 'extra-opening',
		kind: 'open',
		start: '2026-12-15T10:00:00+07:00',
		end: '2026-12-15T12:00:00+07:00',
	};
	const range = { start: '2026-12-15T10:00:00+07:00', end: '2026-12-15T11:00:00+07:00' };

	it('allows an extra opening and rejects the same draft after that opening is removed', () => {
		const onSubmit = vi.fn();
		const props = {
			bookingsByDay: new Map(),
			fields: [],
			initialRange: range,
			weeklyHours: [],
			onRangeChange: vi.fn(),
			onSubmit,
			onValuesChange: vi.fn(),
			siteOffset: '+07:00',
			values: {},
		};
		const { rerender } = render(<BookingCreatePanel {...props} blackoutDates={[extraOpening]} />);
		fireEvent.click(screen.getByRole('button', { name: 'Book' }));
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit).toHaveBeenCalledWith(range);

		onSubmit.mockClear();
		rerender(<BookingCreatePanel {...props} blackoutDates={[]} />);
		fireEvent.click(screen.getByRole('button', { name: 'Book' }));
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByText(/outside opening hours/)).toBeInTheDocument();
	});

	it('rejects a draft that crosses a gap even when both endpoints are in opening hours', () => {
		const onSubmit = vi.fn();
		render(
			<BookingCreatePanel
				bookingsByDay={new Map()}
				fields={[]}
				values={{}}
				onValuesChange={() => {}}
				onRangeChange={() => {}}
				onSubmit={onSubmit}
				siteOffset='+07:00'
				initialRange={{ start: '2026-12-15T11:30:00+07:00', end: '2026-12-15T13:30:00+07:00' }}
				weeklyHours={[
					{ weekday: 1, opens: '09:00', closes: '12:00' },
					{ weekday: 1, opens: '13:00', closes: '17:00' },
				]}
			/>,
		);
		fireEvent.click(screen.getByRole('button', { name: 'Book' }));
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByText(/outside opening hours/)).toBeInTheDocument();
	});

	it('keeps blackout validation active inside an extra opening', () => {
		const onSubmit = vi.fn();
		render(
			<BookingCreatePanel
				bookingsByDay={new Map()}
				fields={[]}
				values={{}}
				onValuesChange={() => {}}
				onRangeChange={() => {}}
				onSubmit={onSubmit}
				siteOffset='+07:00'
				initialRange={range}
				weeklyHours={[]}
				blackoutDates={[
					extraOpening,
					{
						...PARTIAL_BLACKOUT,
						start: '2026-12-15T10:30:00+07:00',
						end: '2026-12-15T11:00:00+07:00',
					},
				]}
			/>,
		);
		fireEvent.click(screen.getByRole('button', { name: 'Book' }));
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.getByText('This time is unavailable: Maintenance')).toBeInTheDocument();
	});
});

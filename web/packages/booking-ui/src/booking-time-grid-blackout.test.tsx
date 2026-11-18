import type { AvailabilityException } from '@booking-core/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookingTimeGrid } from './booking-time-grid';

const PARTIAL_BLACKOUT: AvailabilityException = {
	id: 'blackout-1',
	resourceId: 'resource-1',
	kind: 'block',
	start: '2026-12-15T07:00:00+07:00',
	end: '2026-12-15T11:00:00+07:00',
	note: 'Maintenance',
	createdAt: '2026-11-01T09:00:00+07:00',
};

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('BookingTimeGrid blackout interactions', () => {
	it('does not start or submit a selection when pointer-down occurs inside a blackout', () => {
		// This interaction must be rendered because the regression was a transient
		// selection created by the day column's pointer handler before mouse-up.
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-17T00:00:00Z'));
		const onSelectRange = vi.fn();

		render(
			<BookingTimeGrid
				blackoutDates={[PARTIAL_BLACKOUT]}
				bookingsByDay={new Map()}
				days={['2026-12-15']}
				onSelectBooking={() => {}}
				onSelectRange={onSelectRange}
				siteOffset='+07:00'
			/>,
		);

		const dayColumn = screen.getByTestId('booking-day-column-2026-12-15');
		vi.spyOn(dayColumn, 'getBoundingClientRect').mockReturnValue({
			bottom: 2400,
			height: 2400,
			left: 0,
			right: 200,
			top: 0,
			width: 200,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		fireEvent.pointerDown(dayColumn, { clientY: 800, pointerId: 1 });
		expect(screen.queryByTestId('booking-selection-highlight')).not.toBeInTheDocument();

		fireEvent.pointerUp(dayColumn, { clientY: 800, pointerId: 1 });
		expect(onSelectRange).not.toHaveBeenCalled();
	});
});

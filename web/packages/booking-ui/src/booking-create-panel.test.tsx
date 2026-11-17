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

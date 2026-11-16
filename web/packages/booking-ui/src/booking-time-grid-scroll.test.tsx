import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookingTimeGrid } from './booking-time-grid';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('BookingTimeGrid targeted scrolling', () => {
	it('keeps the requested booking below its lead-in under Strict Mode when today is visible', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-16T01:38:00Z'));
		vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(2400);
		vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
		const onScrollToTime = vi.fn();

		render(
			<StrictMode>
				<BookingTimeGrid
					bookingsByDay={new Map()}
					days={['2026-11-16', '2026-11-17']}
					onScrollToTime={onScrollToTime}
					onSelectBooking={() => {}}
					onSelectRange={() => {}}
					scrollToTime='2026-11-17T14:00:00+07:00'
					scrollToTimeOffsetMinutes={60}
					siteOffset='+07:00'
				/>
			</StrictMode>,
		);

		expect(screen.getByTestId('booking-time-scroll-container').scrollTop).toBe(1300);
		expect(onScrollToTime).toHaveBeenCalledOnce();
	});

	it('waits when the requested booking date is not visible', () => {
		const onScrollToTime = vi.fn();

		render(
			<BookingTimeGrid
				bookingsByDay={new Map()}
				days={['2026-12-14']}
				onScrollToTime={onScrollToTime}
				onSelectBooking={() => {}}
				onSelectRange={() => {}}
				scrollToTime='2026-12-15T09:00:00+07:00'
			/>,
		);

		expect(onScrollToTime).not.toHaveBeenCalled();
	});
});

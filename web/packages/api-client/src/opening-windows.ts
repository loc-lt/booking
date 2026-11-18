import type { AvailabilityException, OpeningHoursRange } from './generated/models';

export interface OpeningWindow {
	startMinutes: number;
	endMinutes: number;
}

/** Site-local clock value. Without a timezone, retain the API's written-in offset convention. */
export function localScheduleTime(timestamp: string, timezone?: string): string {
	if (!timezone) return timestamp.slice(0, 19);
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: timezone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
	}).formatToParts(new Date(timestamp));
	const value = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((part) => part.type === type)?.value;
	return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}`;
}

export function clockMinutes(time: string): number {
	const [hours = 0, minutes = 0, seconds = 0] = time.split(':').map(Number);
	return hours * 60 + minutes + seconds / 60;
}

export function mergeOpeningWindows(windows: OpeningWindow[]): OpeningWindow[] {
	const merged: OpeningWindow[] = [];
	for (const window of [...windows].sort((a, b) => a.startMinutes - b.startMinutes)) {
		if (window.endMinutes <= window.startMinutes) continue;
		const previous = merged.at(-1);
		if (previous && window.startMinutes <= previous.endMinutes) {
			previous.endMinutes = Math.max(previous.endMinutes, window.endMinutes);
		} else merged.push({ ...window });
	}
	return merged;
}

/** Union of effective weekly hours and scoped extra openings. Blocks are applied separately. */
export function openingWindowsForDate(
	date: string,
	weekly: readonly OpeningHoursRange[],
	exceptions: readonly AvailabilityException[],
	timezone?: string,
): OpeningWindow[] {
	const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
	const windows = weekly
		.filter((range) => range.weekday === weekday)
		.map((range) => ({
			startMinutes: clockMinutes(range.opens),
			endMinutes: clockMinutes(range.closes),
		}));
	for (const exception of exceptions) {
		if (exception.kind !== 'open') continue;
		const start = localScheduleTime(exception.start, timezone);
		const end = localScheduleTime(exception.end, timezone);
		if (date < start.slice(0, 10) || date > end.slice(0, 10)) continue;
		windows.push({
			startMinutes: date === start.slice(0, 10) ? clockMinutes(start.slice(11)) : 0,
			endMinutes: date === end.slice(0, 10) ? clockMinutes(end.slice(11)) : 1440,
		});
	}
	return mergeOpeningWindows(windows);
}

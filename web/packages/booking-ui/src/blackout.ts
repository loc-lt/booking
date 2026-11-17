import type { AvailabilityException } from '@booking-core/api-client';

const MINUTES_PER_DAY = 24 * 60;

export interface BlackoutWindow {
	endMinutes: number;
	exception: AvailabilityException;
	label: string;
	startMinutes: number;
}

interface ResourceScope {
	id: string;
	resourceTypeId: string;
	siteId: string;
}

/** `start`/`end`'s own written-in offset ("07" in "...T07:00:00+07:00"), same convention as bookingsOperations.ts's `startHour` — not a UTC conversion, so a date comparison agrees with what the site-local calendar shows. */
function dateKey(isoTimestamp: string): string {
	return isoTimestamp.slice(0, 10);
}

function minutesFromMidnight(isoTimestamp: string): number {
	return Number(isoTimestamp.slice(11, 13)) * 60 + Number(isoTimestamp.slice(14, 16));
}

/** The grid works in whole minutes, so an end with non-zero seconds covers that final minute too. */
function endMinutesFromMidnight(isoTimestamp: string): number {
	return minutesFromMidnight(isoTimestamp) + (Number(isoTimestamp.slice(17, 19)) > 0 ? 1 : 0);
}

function blackoutLabel(exception: AvailabilityException): string {
	return exception.note ?? exception.reasonCode ?? 'Closed';
}

/**
 * Keeps only the exceptions inherited by a resource: its whole site, its
 * resource type at that site, or the resource itself. Resource types remain
 * tenant-wide; `siteId + resourceTypeId` is an intersection, not ownership.
 */
export function availabilityExceptionsForResource(
	exceptions: AvailabilityException[],
	resource: ResourceScope | undefined,
): AvailabilityException[] {
	if (!resource) return [];

	return exceptions.filter((exception) => {
		if (exception.resourceId) return exception.resourceId === resource.id;
		if (exception.siteId !== resource.siteId) return false;
		return !exception.resourceTypeId || exception.resourceTypeId === resource.resourceTypeId;
	});
}

/**
 * The half-open blackout windows intersecting one site-local calendar date.
 * A range ending exactly at midnight does not spill into the next day.
 */
export function blackoutWindowsForDate(
	date: string,
	exceptions: AvailabilityException[],
): BlackoutWindow[] {
	return exceptions
		.flatMap((exception): BlackoutWindow[] => {
			if (exception.kind !== 'block') return [];

			const startDate = dateKey(exception.start);
			const endDate = dateKey(exception.end);
			if (date < startDate || date > endDate) return [];

			const startMinutes = date === startDate ? minutesFromMidnight(exception.start) : 0;
			const endMinutes = date === endDate ? endMinutesFromMidnight(exception.end) : MINUTES_PER_DAY;
			if (endMinutes <= startMinutes) return [];

			return [
				{
					endMinutes,
					exception,
					label: blackoutLabel(exception),
					startMinutes,
				},
			];
		})
		.sort((left, right) => left.startMinutes - right.startMinutes);
}

/** Returns the first block exception overlapping the half-open candidate range. */
export function findOverlappingBlackout(
	range: { end: string; start: string },
	exceptions: AvailabilityException[],
): AvailabilityException | undefined {
	const start = new Date(range.start).getTime();
	const end = new Date(range.end).getTime();

	return exceptions.find(
		(exception) =>
			exception.kind === 'block' &&
			start < new Date(exception.end).getTime() &&
			new Date(exception.start).getTime() < end,
	);
}

/** The reason for a block exception covering every minute of `date`, if one exists. */
export function blackoutLabelForDate(
	date: string,
	exceptions: AvailabilityException[],
): string | undefined {
	return blackoutWindowsForDate(date, exceptions).find(
		(window) => window.startMinutes === 0 && window.endMinutes === MINUTES_PER_DAY,
	)?.label;
}

/** Whether `date` can't be booked into at all: it is past, or a block covers the full day. */
export function isDateDisabled(
	date: string,
	today: string,
	exceptions: AvailabilityException[],
): boolean {
	return date < today || blackoutLabelForDate(date, exceptions) !== undefined;
}

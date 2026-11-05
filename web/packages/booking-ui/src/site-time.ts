/**
 * Every booking/availability timestamp is the site's own local wall clock,
 * written with the site's real timezone offset (docs/api.md's Time row) —
 * e.g. "2026-12-15T09:00:00+07:00" literally means 9am at the site,
 * regardless of the viewer's own browser timezone. These helpers read/write
 * that convention directly from the ISO string's digits — using `Date`'s
 * local-timezone getters/setters here would silently substitute the
 * viewer's own timezone for the site's, which is the bug this file exists to
 * avoid (see rulesOperations.ts's own `startHour` comment for the read side
 * of the same convention).
 */

const DEFAULT_OFFSET = '+00:00';

/** The site-local calendar day a timestamp falls on, e.g. '2026-12-15'. */
export function siteDateKey(iso: string): string {
	return iso.slice(0, 10);
}

/** A timestamp's site-local time of day, as 'HH:MM'. */
export function siteTimeKey(iso: string): string {
	return iso.slice(11, 16);
}

/** Minutes since the site-local midnight a timestamp falls on. */
export function siteMinutesFromMidnight(iso: string): number {
	return Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
}

/**
 * Builds a site-local timestamp from a 'YYYY-MM-DD' key and a minute offset
 * from that day's midnight, rolling over into the next day correctly (e.g.
 * `minutes >= 1440`). `offset` is the site's real timezone offset (e.g.
 * "+07:00"), attached literally — never derived from the browser.
 */
export function combineDateAndMinutesAtOffset(
	dateKey: string,
	minutes: number,
	offset: string = DEFAULT_OFFSET,
): string {
	const [year, month, day] = dateKey.split('-').map(Number);
	// UTC arithmetic here is only ever used to get day/hour/minute rollover
	// right — the result's offset suffix is the site's real one, reattached
	// below, so this never claims the time actually is UTC.
	const base = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
	base.setUTCMinutes(minutes);

	const pad = (n: number) => String(n).padStart(2, '0');
	const outDate = `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-${pad(base.getUTCDate())}`;
	const outTime = `${pad(base.getUTCHours())}:${pad(base.getUTCMinutes())}:00`;
	return `${outDate}T${outTime}${offset}`;
}

/** Builds a site-local timestamp from a 'YYYY-MM-DD' key and a 'HH:MM' time. */
export function combineDateAndTimeAtOffset(
	dateKey: string,
	time: string,
	offset: string = DEFAULT_OFFSET,
): string {
	return `${dateKey}T${time}:00${offset}`;
}

/**
 * The site's current wall-clock date key and minutes-from-midnight, derived
 * from the real current instant and the site's offset — not the viewer's own
 * browser timezone, so "today"/"now" on a calendar grid line up with the
 * site's day even when the viewer is somewhere else entirely.
 */
export function siteNow(offset: string = DEFAULT_OFFSET): { dateKey: string; minutes: number } {
	const match = offset.match(/^([+-])(\d{2}):(\d{2})$/);
	const sign = match?.[1] === '-' ? -1 : 1;
	const offsetMinutes = sign * (Number(match?.[2] ?? 0) * 60 + Number(match?.[3] ?? 0));
	const shifted = new Date(Date.now() + offsetMinutes * 60_000);

	const pad = (n: number) => String(n).padStart(2, '0');
	const dateKey = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
	return { dateKey, minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

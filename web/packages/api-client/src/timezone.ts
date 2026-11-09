/**
 * Computes a site's current UTC offset from its IANA timezone. Used for
 * `Site.currentOffset` (see docs/domain/configuration.md's Time row and the
 * drift-report D7 fix: a fixed offset can't survive daylight saving, so the
 * contract stores a zone, not an offset, and this recomputes the display
 * value on every read instead of storing it alongside the zone.
 */
export function currentOffsetFor(timezone: string, at: Date = new Date()): string {
	const part = new Intl.DateTimeFormat('en-US', {
		timeZone: timezone,
		timeZoneName: 'longOffset',
	})
		.formatToParts(at)
		.find((p) => p.type === 'timeZoneName');

	// "GMT+07:00" / "GMT" (for UTC) → "+07:00" / "+00:00"
	const offset = part?.value.replace('GMT', '') || '';
	return offset === '' ? '+00:00' : offset;
}

/**
 * Formats the instant `ms` as an ISO string written in `offset` (e.g.
 * "+07:00") — the wall-clock digits are shifted to that offset first, not
 * just relabelled, so the string still names the same real instant. Needed
 * because `Date`'s own `toISOString()` only ever writes "Z"/UTC.
 */
export function isoStringAtOffset(ms: number, offset: string): string {
	const sign = offset.startsWith('-') ? -1 : 1;
	const [offsetHours = 0, offsetMinutes = 0] = offset.slice(1).split(':').map(Number);
	const shifted = new Date(ms + sign * (offsetHours * 60 + offsetMinutes) * 60_000);
	const pad = (n: number) => String(n).padStart(2, '0');
	return (
		`${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
		`T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${offset}`
	);
}

/** "Now", written in `offset` — the same convention seed data uses, so a
 * runtime-created record's timestamps don't drift to bare UTC "Z" strings
 * while everything seeded alongside it uses the site's own offset. */
export function nowInSiteOffset(offset: string): string {
	return isoStringAtOffset(Date.now(), offset);
}

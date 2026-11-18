const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Compact elapsed time since `createdAt`, e.g. "3d", "4h", "12m" — for "Requested … ago". */
export function formatWaitingTime(createdAt: string, now: Date): string {
	const elapsed = Math.max(0, now.getTime() - new Date(createdAt).getTime());
	if (elapsed >= DAY) return `${Math.floor(elapsed / DAY)}d`;
	if (elapsed >= HOUR) return `${Math.floor(elapsed / HOUR)}h`;
	return `${Math.max(1, Math.floor(elapsed / MINUTE))}m`;
}

/** A minute count as "45m", "1h 30m", "2d 4h" — for booking lengths and policy windows. */
export function formatMinutes(totalMinutes: number): string {
	const days = Math.floor(totalMinutes / 1440);
	const hours = Math.floor((totalMinutes % 1440) / 60);
	const minutes = Math.floor(totalMinutes % 60);
	const parts: string[] = [];
	if (days > 0) parts.push(`${days}d`);
	if (hours > 0) parts.push(`${hours}h`);
	if (minutes > 0) parts.push(`${minutes}m`);
	return parts.length > 0 ? parts.join(' ') : '0m';
}

/** A booking's length, e.g. "1h 30m". */
export function formatDuration(start: string, end: string): string {
	return formatMinutes(Math.round((new Date(end).getTime() - new Date(start).getTime()) / MINUTE));
}

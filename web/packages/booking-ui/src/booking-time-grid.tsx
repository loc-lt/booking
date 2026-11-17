import type { AvailabilityException, Booking, OpeningHoursRange } from '@booking-core/api-client';
import { Icon } from '@booking-core/ui';
import { cn } from 'cn';
import {
	type CSSProperties,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import type { UnavailableWindow } from './blackout';
import { fullDayUnavailableLabel, unavailableWindowsForDate } from './blackout';
import type { TimeRange } from './booking-occupancy';
import { isBlockingBooking } from './booking-occupancy';
import { BOOKING_STATUS_LABELS } from './booking-status-badge';
import { bookingStatusTone } from './booking-status-tone';
import { formatTime } from './format-date-time';
import {
	combineDateAndMinutesAtOffset,
	siteDateKey,
	siteMinutesFromMidnight,
	siteNow,
} from './site-time';

/** Left-accent + tint per status tone — an at-a-glance read before the label loads. */
const BOOKING_BLOCK_TONE_CLASSES: Record<ReturnType<typeof bookingStatusTone>, string> = {
	active: 'border-l-primary bg-primary/10',
	pending: 'border-l-muted-foreground/70 border-dashed bg-secondary/60',
	neutral: 'border-l-border bg-muted',
};

export type { TimeRange } from './booking-occupancy';

export interface BookingTimeGridProps {
	/** 'YYYY-MM-DD', length 1 for Day view or 7 for Week view. */
	days: string[];
	bookingsByDay: Map<string, Booking[]>;
	/** Fired when a drag, a resize or a move of the draft range settles. */
	onSelectRange: (range: TimeRange) => void;
	onSelectBooking: (booking: Booking) => void;
	/**
	 * Disables drag-to-select entirely (booking blocks stay clickable) — for a
	 * look-only calendar with no booking affordance.
	 */
	readOnly?: boolean;
	/** The range currently shown in a create panel — stays highlighted (and resizable/movable) until replaced or cleared by the caller. */
	selectedRange?: TimeRange | null;
	selectedBookingId?: string;
	/** Defaults to any non-released status (not cancelled/rejected/expired/no_show). */
	isBlocking?: (booking: Booking) => boolean;
	/** Full control over one booking block's content, e.g. to show a tenant's title field. */
	renderBooking?: (booking: Booking) => ReactNode;
	hourHeightPx?: number;
	snapMinutes?: number;
	minSelectionMinutes?: number;
	/** The resource type's required buffer around each booking — shown as a dashed zone attached to it, and off-limits to a drag, resize or move, same as the booking itself. */
	bufferMinutes?: number;
	/** Scoped availability exceptions: blackouts are shaded; extra openings extend weeklyHours. */
	blackoutDates?: AvailabilityException[];
	/** Effective weekly hours; omitted means no schedule shading. Empty means normally closed. */
	weeklyHours?: OpeningHoursRange[];
	siteTimezone?: string;
	moveSelectionLabel?: string;
	resizeStartLabel?: string;
	resizeEndLabel?: string;
	/** ISO timestamp whose time should be aligned with the top of the internal timeline. */
	scrollToTime?: string;
	/** Minutes of timeline context to leave visible before `scrollToTime`. */
	scrollToTimeOffsetMinutes?: number;
	/** Fired after `scrollToTime` has been applied to a visible day. */
	onScrollToTime?: () => void;
	/** The site's real timezone offset (e.g. "+07:00") — every range this grid produces is written in it, and "today"/"now" are computed from it, not the viewer's browser timezone. See site-time.ts. */
	siteOffset?: string;
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const DEFAULT_HOUR_HEIGHT_PX = 100;
const DEFAULT_SNAP_MINUTES = 15;
const DEFAULT_MIN_SELECTION_MINUTES = 30;
const DEFAULT_BUFFER_MINUTES = 0;
const DEFAULT_BLACKOUT_DATES: AvailabilityException[] = [];
// Below this, a block isn't tall enough to fit two lines without clipping.
const TWO_LINE_BLOCK_MIN_HEIGHT_PX = 36;
const MINUTES_PER_DAY = 24 * 60;
const NOW_REFRESH_INTERVAL_MS = 60_000;
// Half the resize handle's own height (`h-5` = 20px), so it centers on the block's border.
const RESIZE_HANDLE_HALF_HEIGHT_PX = 10;
const MIN_DAY_COLUMN_WIDTH_PX = 80;
const BLACKOUT_PATTERN_STYLE: CSSProperties = {
	backgroundColor: 'color-mix(in oklab, var(--muted) 85%, transparent)',
	backgroundImage:
		'repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in oklab, var(--muted-foreground) 22%, transparent) 6px 8px)',
};

function toLocalDate(date: string): Date {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

function timeLabel(minutes: number): string {
	const hours = Math.floor(minutes / 60);
	const remainder = Math.floor(minutes % 60);
	return `${String(hours).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
}

function formatDuration(totalMinutes: number): string {
	return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

export function scrollTopForTime(
	minutes: number,
	hourHeightPx: number,
	scrollHeight: number,
	clientHeight: number,
): number {
	return clamp((minutes / 60) * hourHeightPx, 0, Math.max(scrollHeight - clientHeight, 0));
}

function snapToStep(minutes: number, step: number): number {
	return Math.round(minutes / step) * step;
}

/**
 * A blocking booking's [start, end), expanded by the resource type's buffer on
 * each side — the real window nothing else may be dragged into, matching the
 * server's own `overlapsWithBuffer` check (bookingsOperations.ts).
 */
function bufferedWindow(booking: Booking, bufferMinutes: number): { end: number; start: number } {
	return {
		end: siteMinutesFromMidnight(booking.end) + bufferMinutes,
		start: siteMinutesFromMidnight(booking.start) - bufferMinutes,
	};
}

function blockingWindows(
	bookings: Booking[],
	isBlocking: (booking: Booking) => boolean,
	bufferMinutes: number,
	blackoutWindows: UnavailableWindow[],
): { end: number; start: number }[] {
	return [
		...bookings.filter(isBlocking).map((booking) => bufferedWindow(booking, bufferMinutes)),
		...blackoutWindows.map((window) => ({
			end: window.endMinutes,
			start: window.startMinutes,
		})),
	];
}

/**
 * A snapped pointer-down can land inside a booking's buffered window even when
 * the click itself was in the free space beside it (snap 60, buffer 15: a click
 * at 10:20 snaps to 10:00, inside the 10:00–10:15 buffer) — which would collapse
 * the drag to zero width. Nudge such an anchor to the window's nearest edge.
 */
export function nudgeOutsideBufferedWindows(
	bookings: Booking[],
	minutes: number,
	isBlocking: (booking: Booking) => boolean,
	bufferMinutes: number,
	blackoutWindows: UnavailableWindow[] = [],
): number {
	for (const { start, end } of blockingWindows(
		bookings,
		isBlocking,
		bufferMinutes,
		blackoutWindows,
	)) {
		if (minutes > start && minutes < end) {
			return minutes - start < end - minutes ? start : end;
		}
	}

	return minutes;
}

/**
 * The widest [lower, upper] minute range a drag anchored at `anchorMinutes` is
 * allowed to grow into on this day — bounded by the nearest blocking booking
 * (plus its buffer) on either side, so a drag can't be extended across one
 * that's already there, or into the dead time it reserves around itself.
 */
export function getDragBounds(
	bookings: Booking[],
	anchorMinutes: number,
	isBlocking: (booking: Booking) => boolean,
	bufferMinutes: number,
	blackoutWindows: UnavailableWindow[] = [],
): { lower: number; upper: number } {
	let lower = 0;
	let upper = MINUTES_PER_DAY;

	for (const { start, end } of blockingWindows(
		bookings,
		isBlocking,
		bufferMinutes,
		blackoutWindows,
	)) {
		if (anchorMinutes > start && anchorMinutes < end) {
			return { lower: anchorMinutes, upper: anchorMinutes };
		}

		if (end <= anchorMinutes) {
			lower = Math.max(lower, end);
		} else if (start >= anchorMinutes) {
			upper = Math.min(upper, start);
		}
	}

	return { lower, upper };
}

/**
 * The valid [lower, upper] range for a fixed-`durationMinutes` block's start
 * time, given it would ideally start at `desiredStart` — like `getDragBounds`,
 * but for moving a whole block rather than resizing one edge of it.
 */
export function getMoveBounds(
	bookings: Booking[],
	desiredStart: number,
	durationMinutes: number,
	isBlocking: (booking: Booking) => boolean,
	bufferMinutes: number,
	blackoutWindows: UnavailableWindow[] = [],
): { lower: number; upper: number } {
	let lower = 0;
	let upper = MINUTES_PER_DAY - durationMinutes;
	const desiredEnd = desiredStart + durationMinutes;

	for (const { start, end } of blockingWindows(
		bookings,
		isBlocking,
		bufferMinutes,
		blackoutWindows,
	)) {
		if (end <= desiredStart) {
			lower = Math.max(lower, end);
		} else if (start >= desiredEnd) {
			upper = Math.min(upper, start - durationMinutes);
		} else {
			const before = start - durationMinutes;
			const after = end;
			if (Math.abs(desiredStart - before) <= Math.abs(desiredStart - after)) {
				upper = Math.min(upper, before);
			} else {
				lower = Math.max(lower, after);
			}
		}
	}

	return { lower, upper: Math.max(upper, lower) };
}

/**
 * The latest a moved block starting at `startMinutes` is allowed to end — the
 * start of the next blocking booking (minus its buffer) below it, or the end
 * of the day.
 */
export function getMoveMaxEnd(
	bookings: Booking[],
	startMinutes: number,
	isBlocking: (booking: Booking) => boolean,
	bufferMinutes: number,
	blackoutWindows: UnavailableWindow[] = [],
): number {
	let maxEnd = MINUTES_PER_DAY;

	for (const { start } of blockingWindows(bookings, isBlocking, bufferMinutes, blackoutWindows)) {
		if (start > startMinutes) {
			maxEnd = Math.min(maxEnd, start);
		}
	}

	return maxEnd;
}

type Drag = { endMinutes: number; startMinutes: number };
type ResizeEdge = 'end' | 'start';
type ResizeDrag = { edge: ResizeEdge; minutes: number };
// The selected block currently being dragged to a new day/time — `date` and
// `startMinutes` track the live drop target; `durationMinutes` stays fixed for
// the whole gesture. `endMinutes` is normally `startMinutes + durationMinutes`,
// but shrinks to fit a gap between two bookings shorter than its full duration.
type MoveDrag = { date: string; durationMinutes: number; endMinutes: number; startMinutes: number };

function DayColumn({
	blackoutLabel,
	blackoutWindows,
	bookings,
	bufferMinutes,
	date,
	disabled,
	hourHeightPx,
	isBlocking,
	isToday,
	minSelectionMinutes,
	moveDrag,
	moveSelectionLabel,
	onMoveEnd,
	onMoveMove,
	onMoveStart,
	onSelectBooking,
	onSelectRange,
	pastFloorMinutes,
	readOnly,
	renderBooking,
	resizeEndLabel,
	resizeStartLabel,
	selectedBookingId,
	selectedRange,
	siteOffset,
	snapMinutes,
}: {
	/** The reason shown on this column's disabled overlay when it's blacked out — `undefined` for a plain past day. */
	blackoutLabel?: string;
	blackoutWindows: UnavailableWindow[];
	bookings: Booking[];
	bufferMinutes: number;
	date: string;
	/** A whole day that can't be dragged on at all — a past date or a blacked-out one — shown greyed out with `blackoutLabel` if set. */
	disabled: boolean;
	hourHeightPx: number;
	isBlocking: (booking: Booking) => boolean;
	isToday: boolean;
	minSelectionMinutes: number;
	moveDrag: MoveDrag | null;
	moveSelectionLabel: string;
	onMoveEnd: (event: PointerEvent<HTMLButtonElement>) => void;
	onMoveMove: (event: PointerEvent<HTMLButtonElement>) => void;
	onMoveStart: (event: PointerEvent<HTMLButtonElement>, date: string) => void;
	onSelectBooking: (booking: Booking) => void;
	onSelectRange: (range: TimeRange) => void;
	/** The earliest minute a drag/resize/move may touch on this day — `0` except on today, where it's the current time, so the past can't be selected. */
	pastFloorMinutes: number;
	readOnly: boolean;
	renderBooking?: (booking: Booking) => ReactNode;
	resizeEndLabel: string;
	resizeStartLabel: string;
	selectedBookingId: string | undefined;
	selectedRange: TimeRange | null;
	siteOffset: string;
	snapMinutes: number;
}) {
	const gridHeightPx = hourHeightPx * HOURS.length;
	const containerRef = useRef<HTMLDivElement>(null);
	const [drag, setDrag] = useState<Drag | null>(null);
	const [resizeDrag, setResizeDrag] = useState<ResizeDrag | null>(null);
	// A disabled day (past, or blacked out) never accepts a new drag/resize/move,
	// same as the caller's own `readOnly` — this is just a second, per-day source
	// of the same restriction.
	const interactionDisabled = readOnly || disabled;

	const rawMinutesFromPointer = (clientY: number): number => {
		const rect = containerRef.current?.getBoundingClientRect();
		if (!rect) return 0;

		return clamp(((clientY - rect.top) / hourHeightPx) * 60, pastFloorMinutes, MINUTES_PER_DAY);
	};

	// `snapAnchor` shifts the snap grid onto a fixed edge (a drag's anchor, a
	// resize's opposite edge) so a block starting off-grid at a buffer edge
	// still grows in whole slot-size steps.
	const minutesFromPointer = (clientY: number, snapAnchor = 0): number => {
		const rawMinutes = rawMinutesFromPointer(clientY);
		return clamp(
			snapAnchor + snapToStep(rawMinutes - snapAnchor, snapMinutes),
			pastFloorMinutes,
			MINUTES_PER_DAY,
		);
	};

	const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
		const rawMinutes = rawMinutesFromPointer(event.clientY);
		if (
			blackoutWindows.some(
				(window) => rawMinutes >= window.startMinutes && rawMinutes < window.endMinutes,
			)
		) {
			return;
		}

		event.currentTarget.setPointerCapture(event.pointerId);
		const minutes = clamp(
			nudgeOutsideBufferedWindows(
				bookings,
				minutesFromPointer(event.clientY),
				isBlocking,
				bufferMinutes,
				blackoutWindows,
			),
			pastFloorMinutes,
			MINUTES_PER_DAY,
		);
		setDrag({ endMinutes: minutes, startMinutes: minutes });
	};

	const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (!drag) return;

		const bounds = getDragBounds(
			bookings,
			drag.startMinutes,
			isBlocking,
			bufferMinutes,
			blackoutWindows,
		);
		const minutes = clamp(
			minutesFromPointer(event.clientY, drag.startMinutes),
			bounds.lower,
			bounds.upper,
		);
		setDrag((current) => current && { ...current, endMinutes: minutes });
	};

	const handlePointerUp = () => {
		if (!drag) return;

		const bounds = getDragBounds(
			bookings,
			drag.startMinutes,
			isBlocking,
			bufferMinutes,
			blackoutWindows,
		);
		const start = clamp(Math.min(drag.startMinutes, drag.endMinutes), bounds.lower, bounds.upper);
		let end = clamp(Math.max(drag.startMinutes, drag.endMinutes), bounds.lower, bounds.upper);

		if (end - start < minSelectionMinutes) {
			end = Math.min(start + minSelectionMinutes, bounds.upper);
		}

		setDrag(null);

		// No free space at all at this anchor — drop the drag instead of
		// committing a zero-width range the create panel couldn't work with.
		if (end <= start) return;

		onSelectRange({
			start: combineDateAndMinutesAtOffset(date, start, siteOffset),
			end: combineDateAndMinutesAtOffset(date, end, siteOffset),
		});
	};

	// While actively dragging, the live drag wins; once released, fall back to
	// the caller's persisted selection (if it's on this day) so the highlight
	// stays put instead of vanishing the instant the pointer lifts.
	const highlight = drag
		? {
				endMinutes: Math.max(drag.startMinutes, drag.endMinutes),
				startMinutes: Math.min(drag.startMinutes, drag.endMinutes),
			}
		: selectedRange && siteDateKey(selectedRange.start) === date
			? {
					endMinutes:
						resizeDrag?.edge === 'end'
							? resizeDrag.minutes
							: siteMinutesFromMidnight(selectedRange.end),
					startMinutes:
						resizeDrag?.edge === 'start'
							? resizeDrag.minutes
							: siteMinutesFromMidnight(selectedRange.start),
				}
			: null;

	const moveGhost =
		moveDrag && moveDrag.date === date
			? { endMinutes: moveDrag.endMinutes, startMinutes: moveDrag.startMinutes }
			: null;

	const isEditableSelection =
		!interactionDisabled &&
		!drag &&
		!moveDrag &&
		selectedRange !== null &&
		siteDateKey(selectedRange.start) === date;

	const handleEdgeResizeStart = (edge: ResizeEdge) => (event: PointerEvent<HTMLButtonElement>) => {
		if (!highlight) return;

		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		setResizeDrag({
			edge,
			minutes: edge === 'start' ? highlight.startMinutes : highlight.endMinutes,
		});
	};

	const handleEdgeResizeMove = (event: PointerEvent<HTMLButtonElement>) => {
		if (!resizeDrag || !highlight) return;

		event.stopPropagation();

		if (resizeDrag.edge === 'start') {
			const bounds = getDragBounds(
				bookings,
				highlight.endMinutes,
				isBlocking,
				bufferMinutes,
				blackoutWindows,
			);
			const minutes = clamp(
				minutesFromPointer(event.clientY, highlight.endMinutes),
				bounds.lower,
				highlight.endMinutes - minSelectionMinutes,
			);
			setResizeDrag({ edge: 'start', minutes });
		} else {
			const bounds = getDragBounds(
				bookings,
				highlight.startMinutes,
				isBlocking,
				bufferMinutes,
				blackoutWindows,
			);
			const minutes = clamp(
				minutesFromPointer(event.clientY, highlight.startMinutes),
				highlight.startMinutes + minSelectionMinutes,
				bounds.upper,
			);
			setResizeDrag({ edge: 'end', minutes });
		}
	};

	const handleEdgeResizeEnd = (event: PointerEvent<HTMLButtonElement>) => {
		if (!resizeDrag || !highlight) return;

		event.stopPropagation();
		setResizeDrag(null);
		onSelectRange({
			start: combineDateAndMinutesAtOffset(
				date,
				resizeDrag.edge === 'start' ? resizeDrag.minutes : highlight.startMinutes,
				siteOffset,
			),
			end: combineDateAndMinutesAtOffset(
				date,
				resizeDrag.edge === 'end' ? resizeDrag.minutes : highlight.endMinutes,
				siteOffset,
			),
		});
	};

	const blockHeight = highlight
		? Math.max(((highlight.endMinutes - highlight.startMinutes) / 60) * hourHeightPx, 4)
		: 0;
	const moveGhostHeight = moveGhost
		? Math.max(((moveGhost.endMinutes - moveGhost.startMinutes) / 60) * hourHeightPx, 4)
		: 0;

	return (
		<div
			className={cn(
				'relative touch-none border-l select-none',
				isToday ? 'bg-primary/5' : undefined,
			)}
			data-testid={`booking-day-column-${date}`}
			onPointerDown={interactionDisabled ? undefined : handlePointerDown}
			onPointerMove={interactionDisabled ? undefined : handlePointerMove}
			onPointerUp={interactionDisabled ? undefined : handlePointerUp}
			ref={containerRef}
			style={{ height: gridHeightPx }}
		>
			{HOURS.map((hour) => (
				<div className='border-t' key={hour} style={{ height: hourHeightPx }} />
			))}

			{disabled ? (
				<div
					className={cn(
						'pointer-events-none absolute inset-0 flex items-center justify-center p-2 text-center text-xs font-medium',
						blackoutLabel
							? 'border-muted-foreground/40 text-foreground border-y'
							: 'bg-muted/60 text-muted-foreground',
					)}
					data-testid={`booking-day-disabled-${date}`}
					style={blackoutLabel && blackoutWindows.length === 0 ? BLACKOUT_PATTERN_STYLE : undefined}
				>
					{blackoutWindows.length === 0 ? blackoutLabel : null}
				</div>
			) : pastFloorMinutes > 0 ? (
				<div
					className='bg-muted/60 pointer-events-none absolute inset-x-0 top-0'
					data-testid={`booking-day-past-${date}`}
					style={{ height: (pastFloorMinutes / 60) * hourHeightPx }}
				/>
			) : null}

			{blackoutWindows.length > 0
				? blackoutWindows.map((window) => {
						const height = ((window.endMinutes - window.startMinutes) / 60) * hourHeightPx;
						const timeRange = `${timeLabel(window.startMinutes)}–${timeLabel(window.endMinutes)}`;

						return (
							<div
								className='border-muted-foreground/40 text-foreground pointer-events-none absolute inset-x-0 flex flex-col items-center justify-center overflow-hidden border-y px-1 text-center text-xs font-medium'
								data-testid={
									window.exception
										? `booking-blackout-${window.exception.id}`
										: `booking-closed-${date}-${window.startMinutes}`
								}
								key={`${window.exception?.id ?? 'closed'}-${window.startMinutes}`}
								style={{
									...BLACKOUT_PATTERN_STYLE,
									height: Math.max(height, 2),
									top: (window.startMinutes / 60) * hourHeightPx,
								}}
								title={`${timeRange} · ${window.label}`}
							>
								<span className='truncate'>{window.label}</span>
								{height >= TWO_LINE_BLOCK_MIN_HEIGHT_PX ? (
									<span className='truncate font-normal'>{timeRange}</span>
								) : null}
							</div>
						);
					})
				: null}

			{bufferMinutes > 0
				? bookings.flatMap((booking) => {
						if (!isBlocking(booking)) return [];

						const start = siteMinutesFromMidnight(booking.start);
						const end = siteMinutesFromMidnight(booking.end);
						const bufferStart = Math.max(start - bufferMinutes, 0);
						const bufferEnd = Math.min(end + bufferMinutes, MINUTES_PER_DAY);
						const zones: ReactNode[] = [];

						if (bufferStart < start) {
							zones.push(
								<div
									className='border-muted-foreground/40 bg-muted-foreground/10 pointer-events-none absolute inset-x-1 rounded-t-md border-x border-t border-dashed'
									data-testid={`booking-buffer-before-${booking.id}`}
									key={`${booking.id}-buffer-before`}
									style={{
										height: ((start - bufferStart) / 60) * hourHeightPx,
										top: (bufferStart / 60) * hourHeightPx,
									}}
								/>,
							);
						}

						if (bufferEnd > end) {
							zones.push(
								<div
									className='border-muted-foreground/40 bg-muted-foreground/10 pointer-events-none absolute inset-x-1 rounded-b-md border-x border-b border-dashed'
									data-testid={`booking-buffer-after-${booking.id}`}
									key={`${booking.id}-buffer-after`}
									style={{
										height: ((bufferEnd - end) / 60) * hourHeightPx,
										top: (end / 60) * hourHeightPx,
									}}
								/>,
							);
						}

						return zones;
					})
				: null}

			{bookings.map((booking) => {
				const top = (siteMinutesFromMidnight(booking.start) / 60) * hourHeightPx;
				const height =
					((siteMinutesFromMidnight(booking.end) - siteMinutesFromMidnight(booking.start)) / 60) *
					hourHeightPx;
				const fitsTwoLines = height >= TWO_LINE_BLOCK_MIN_HEIGHT_PX;

				return (
					<button
						className={cn(
							'absolute inset-x-1 overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-xs shadow-sm transition-shadow hover:shadow-md',
							BOOKING_BLOCK_TONE_CLASSES[bookingStatusTone(booking.status)],
							booking.id === selectedBookingId ? 'ring-primary ring-2' : 'ring-border/60 ring-1',
						)}
						key={booking.id}
						onClick={() => onSelectBooking(booking)}
						onPointerDown={(event) => event.stopPropagation()}
						style={{ height: Math.max(height, 4), top }}
						type='button'
					>
						{renderBooking ? (
							renderBooking(booking)
						) : fitsTwoLines ? (
							<>
								<span className='text-foreground block truncate leading-tight font-semibold'>
									{formatTime(booking.start)} – {formatTime(booking.end)}
								</span>
								<span className='text-muted-foreground block truncate leading-tight'>
									{BOOKING_STATUS_LABELS[booking.status]}
								</span>
							</>
						) : (
							<span className='text-foreground block truncate font-semibold'>
								{formatTime(booking.start)}
							</span>
						)}
					</button>
				);
			})}

			{highlight ? (
				<button
					aria-label={moveSelectionLabel}
					className={cn(
						'absolute inset-x-1 flex items-center justify-center overflow-hidden rounded-md transition-opacity',
						moveDrag
							? 'pointer-events-none opacity-0'
							: 'bg-primary/25 ring-primary cursor-grab ring-1 active:cursor-grabbing',
					)}
					data-testid='booking-selection-highlight'
					onPointerDown={
						interactionDisabled || moveDrag ? undefined : (event) => onMoveStart(event, date)
					}
					onPointerMove={interactionDisabled ? undefined : onMoveMove}
					onPointerUp={interactionDisabled ? undefined : onMoveEnd}
					style={{ height: blockHeight, top: (highlight.startMinutes / 60) * hourHeightPx }}
					type='button'
				>
					{/* Hidden below one slot's worth of drag — right after
					pointer-down, before any movement, the selection is still
					zero-width ("0h 0m"), which reads as a glitch rather than a
					real duration. */}
					{highlight.endMinutes - highlight.startMinutes >= minSelectionMinutes ? (
						<span className='text-primary truncate px-1 text-xs font-medium'>
							{formatDuration(highlight.endMinutes - highlight.startMinutes)}
						</span>
					) : null}
				</button>
			) : null}

			{isEditableSelection && highlight ? (
				<>
					<button
						aria-label={resizeStartLabel}
						className='bg-primary text-primary-foreground absolute left-1/2 flex h-5 w-6 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded'
						data-testid='booking-resize-handle-start'
						onPointerDown={handleEdgeResizeStart('start')}
						onPointerMove={handleEdgeResizeMove}
						onPointerUp={handleEdgeResizeEnd}
						style={{
							top: (highlight.startMinutes / 60) * hourHeightPx - RESIZE_HANDLE_HALF_HEIGHT_PX,
						}}
						type='button'
					>
						<Icon className='size-3' name='GripHorizontal' />
					</button>
					<button
						aria-label={resizeEndLabel}
						className='bg-primary text-primary-foreground absolute left-1/2 flex h-5 w-6 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded'
						data-testid='booking-resize-handle-end'
						onPointerDown={handleEdgeResizeStart('end')}
						onPointerMove={handleEdgeResizeMove}
						onPointerUp={handleEdgeResizeEnd}
						style={{
							top: (highlight.endMinutes / 60) * hourHeightPx - RESIZE_HANDLE_HALF_HEIGHT_PX,
						}}
						type='button'
					>
						<Icon className='size-3' name='GripHorizontal' />
					</button>
				</>
			) : null}

			{moveGhost ? (
				<div
					className='border-primary bg-primary/25 pointer-events-none absolute inset-x-1 flex items-center justify-center overflow-hidden rounded-md border-2 border-dashed'
					data-testid='booking-move-preview'
					style={{ height: moveGhostHeight, top: (moveGhost.startMinutes / 60) * hourHeightPx }}
				>
					<span className='text-primary truncate px-1 text-xs font-medium'>
						{formatDuration(moveGhost.endMinutes - moveGhost.startMinutes)}
					</span>
				</div>
			) : null}
		</div>
	);
}

/** Week/Day drag-to-select time grid — drag on a day column to pick a booking's time range, or drag an already-selected (not yet submitted) block to move it. */
export function BookingTimeGrid({
	days,
	bookingsByDay,
	onSelectRange,
	onSelectBooking,
	readOnly = false,
	selectedRange = null,
	selectedBookingId,
	isBlocking = isBlockingBooking,
	renderBooking,
	hourHeightPx = DEFAULT_HOUR_HEIGHT_PX,
	snapMinutes = DEFAULT_SNAP_MINUTES,
	minSelectionMinutes = DEFAULT_MIN_SELECTION_MINUTES,
	bufferMinutes = DEFAULT_BUFFER_MINUTES,
	blackoutDates = DEFAULT_BLACKOUT_DATES,
	weeklyHours,
	siteTimezone,
	moveSelectionLabel = 'Move selection',
	resizeStartLabel = 'Resize start',
	resizeEndLabel = 'Resize end',
	scrollToTime,
	scrollToTimeOffsetMinutes = 0,
	onScrollToTime,
	siteOffset = '+00:00',
}: BookingTimeGridProps) {
	// Only used to trigger a periodic rerender — "today"/"now" themselves are
	// derived from `siteNow(siteOffset)` below, not from this tick, so they
	// reflect the site's wall clock rather than the viewer's browser timezone.
	const [, setClockTick] = useState(0);
	const [moveDrag, setMoveDrag] = useState<MoveDrag | null>(null);
	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const columnsRef = useRef<HTMLDivElement>(null);
	// The pointer's grabbed position relative to the block's start, in minutes
	// — held constant for the whole gesture so the block doesn't jump to
	// re-center under the cursor when the drag begins.
	const moveGrabOffsetRef = useRef(0);

	useEffect(() => {
		const interval = setInterval(() => setClockTick((tick) => tick + 1), NOW_REFRESH_INTERVAL_MS);
		return () => clearInterval(interval);
	}, []);

	const { dateKey: today, minutes: nowMinutes } = siteNow(siteOffset);
	// A whole day that can't be dragged on at all — see `pastFloorMinutes` below
	// for today's own partial (still-draggable) restriction.
	const windowsForDate = (date: string) =>
		unavailableWindowsForDate(date, blackoutDates, weeklyHours, siteTimezone);
	const isDayDisabled = (date: string): boolean =>
		date < today || fullDayUnavailableLabel(windowsForDate(date)) !== undefined;
	const gridTemplateColumns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
	// Only Week view's multiple columns need a scroll floor — Day view's single
	// column should just fill whatever width it's given, phone included.
	const minContentWidth = { minWidth: days.length * MIN_DAY_COLUMN_WIDTH_PX };
	const showNowIndicator = days.includes(today);
	const nowTopPx = (nowMinutes / 60) * hourHeightPx;

	const appliedScrollToTimeRef = useRef<string | undefined>(undefined);
	const didSetInitialScrollRef = useRef(false);
	useLayoutEffect(() => {
		const container = scrollContainerRef.current;
		if (!container) return;

		// A requested booking always wins over the ordinary "land on now"
		// position. Keeping both paths in one effect also makes this stable under
		// React Strict Mode's development-only second effect setup.
		if (scrollToTime) {
			const scrollTargetKey = `${scrollToTime}:${scrollToTimeOffsetMinutes}`;
			if (
				appliedScrollToTimeRef.current === scrollTargetKey ||
				!days.includes(siteDateKey(scrollToTime))
			) {
				return;
			}

			container.scrollTop = scrollTopForTime(
				siteMinutesFromMidnight(scrollToTime) - scrollToTimeOffsetMinutes,
				hourHeightPx,
				container.scrollHeight,
				container.clientHeight,
			);
			appliedScrollToTimeRef.current = scrollTargetKey;
			didSetInitialScrollRef.current = true;
			onScrollToTime?.();
			return;
		}

		if (didSetInitialScrollRef.current) return;
		didSetInitialScrollRef.current = true;
		if (!showNowIndicator) return;

		const maxScrollTop = container.scrollHeight - container.clientHeight;
		container.scrollTop = clamp(nowTopPx - container.clientHeight / 2, 0, maxScrollTop);
	}, [
		days,
		hourHeightPx,
		nowTopPx,
		onScrollToTime,
		scrollToTime,
		scrollToTimeOffsetMinutes,
		showNowIndicator,
	]);

	const minutesFromClientY = (clientY: number, floorMinutes = 0): number => {
		const rect = columnsRef.current?.getBoundingClientRect();
		if (!rect) return 0;

		const rawMinutes = ((clientY - rect.top) / hourHeightPx) * 60;
		return clamp(snapToStep(rawMinutes, snapMinutes), floorMinutes, MINUTES_PER_DAY);
	};

	const dateFromClientX = (clientX: number): string => {
		const rect = columnsRef.current?.getBoundingClientRect();
		const fallback = days[0] ?? '';
		if (!rect || days.length === 0) return fallback;

		const index = clamp(
			Math.floor(((clientX - rect.left) / rect.width) * days.length),
			0,
			days.length - 1,
		);
		return days[index] ?? fallback;
	};

	const handleMoveStart = (event: PointerEvent<HTMLButtonElement>, date: string) => {
		if (readOnly || !selectedRange || siteDateKey(selectedRange.start) !== date) return;

		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);

		const startMinutes = siteMinutesFromMidnight(selectedRange.start);
		const endMinutes = siteMinutesFromMidnight(selectedRange.end);
		moveGrabOffsetRef.current = minutesFromClientY(event.clientY) - startMinutes;

		setMoveDrag({ date, durationMinutes: endMinutes - startMinutes, endMinutes, startMinutes });
	};

	const handleMoveMove = (event: PointerEvent<HTMLButtonElement>) => {
		if (!moveDrag) return;

		event.stopPropagation();

		// A disabled target day (past, or fully blacked out) keeps the ghost on the
		// drag's current (valid) day instead of jumping into one it can't land on.
		const rawTargetDate = dateFromClientX(event.clientX);
		const targetDate = isDayDisabled(rawTargetDate) ? moveDrag.date : rawTargetDate;
		const targetBookings = bookingsByDay.get(targetDate) ?? [];
		const targetBlackoutWindows = windowsForDate(targetDate);
		const targetFloorMinutes = targetDate === today ? nowMinutes : 0;
		const pointerMinutes = minutesFromClientY(event.clientY, targetFloorMinutes);
		const desiredStart = pointerMinutes - moveGrabOffsetRef.current;

		const bounds = getMoveBounds(
			targetBookings,
			desiredStart,
			moveDrag.durationMinutes,
			isBlocking,
			bufferMinutes,
			targetBlackoutWindows,
		);
		const lower = Math.max(bounds.lower, targetFloorMinutes);
		const boundedStart = clamp(desiredStart, lower, Math.max(bounds.upper, lower));
		const startMinutes = clamp(
			boundedStart,
			targetFloorMinutes,
			MINUTES_PER_DAY - moveDrag.durationMinutes,
		);
		const endMinutes = Math.min(
			startMinutes + moveDrag.durationMinutes,
			getMoveMaxEnd(targetBookings, startMinutes, isBlocking, bufferMinutes, targetBlackoutWindows),
		);

		setMoveDrag({
			date: targetDate,
			durationMinutes: moveDrag.durationMinutes,
			endMinutes,
			startMinutes,
		});
	};

	const handleMoveEnd = (event: PointerEvent<HTMLButtonElement>) => {
		if (!moveDrag) return;

		event.stopPropagation();
		setMoveDrag(null);

		if (moveDrag.endMinutes - moveDrag.startMinutes < minSelectionMinutes) return;

		onSelectRange({
			start: combineDateAndMinutesAtOffset(moveDrag.date, moveDrag.startMinutes, siteOffset),
			end: combineDateAndMinutesAtOffset(moveDrag.date, moveDrag.endMinutes, siteOffset),
		});
	};

	return (
		<div className='flex min-h-0 flex-1 flex-col overflow-x-auto'>
			<div className='flex min-h-0 flex-1 flex-col' style={minContentWidth}>
				<div className='flex shrink-0'>
					<div className='w-14 shrink-0' />
					<div className='grid flex-1' style={gridTemplateColumns}>
						{days.map((day) => {
							const isToday = day === today;
							const date = toLocalDate(day);

							return (
								<div
									className={cn(
										'flex items-center justify-center gap-1.5 border-b py-2 text-sm',
										isToday ? 'text-primary' : undefined,
									)}
									key={day}
								>
									<span className='text-muted-foreground'>
										{date.toLocaleDateString(undefined, { weekday: 'short' })}
									</span>
									<span
										className={cn(
											'flex size-6 items-center justify-center rounded-full font-medium',
											isToday ? 'bg-primary text-primary-foreground' : undefined,
										)}
									>
										{date.getDate()}
									</span>
								</div>
							);
						})}
					</div>
				</div>

				<div
					className='no-scrollbar min-h-0 flex-1 overflow-y-auto pt-2'
					data-testid='booking-time-scroll-container'
					ref={scrollContainerRef}
				>
					<div className='relative flex'>
						<div className='w-14 shrink-0'>
							{HOURS.map((hour) => (
								<div className='relative' key={hour} style={{ height: hourHeightPx }}>
									<span className='text-muted-foreground absolute right-2 -translate-y-1/2 text-xs'>
										{timeLabel(hour * 60)}
									</span>
								</div>
							))}
						</div>
						<div className='grid flex-1' ref={columnsRef} style={gridTemplateColumns}>
							{days.map((day) => (
								<DayColumn
									blackoutLabel={fullDayUnavailableLabel(windowsForDate(day))}
									blackoutWindows={windowsForDate(day)}
									bookings={bookingsByDay.get(day) ?? []}
									bufferMinutes={bufferMinutes}
									date={day}
									disabled={isDayDisabled(day)}
									hourHeightPx={hourHeightPx}
									isBlocking={isBlocking}
									isToday={day === today}
									key={day}
									minSelectionMinutes={minSelectionMinutes}
									moveDrag={moveDrag}
									moveSelectionLabel={moveSelectionLabel}
									onMoveEnd={handleMoveEnd}
									onMoveMove={handleMoveMove}
									onMoveStart={handleMoveStart}
									onSelectBooking={onSelectBooking}
									onSelectRange={onSelectRange}
									pastFloorMinutes={day === today ? nowMinutes : 0}
									readOnly={readOnly}
									renderBooking={renderBooking}
									resizeEndLabel={resizeEndLabel}
									resizeStartLabel={resizeStartLabel}
									selectedBookingId={selectedBookingId}
									selectedRange={selectedRange}
									siteOffset={siteOffset}
									snapMinutes={snapMinutes}
								/>
							))}
						</div>

						{showNowIndicator ? (
							<div
								className='pointer-events-none absolute inset-x-0 z-10 flex -translate-y-1/2 items-center'
								data-testid='booking-now-indicator'
								style={{ top: nowTopPx }}
							>
								<div className='flex w-14 shrink-0 justify-end pr-1.5'>
									<span className='rounded bg-red-500 px-1.5 py-0.5 text-[10px] leading-none font-medium text-white'>
										{timeLabel(nowMinutes)}
									</span>
								</div>
								<div className='h-px flex-1 bg-red-500' />
							</div>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}

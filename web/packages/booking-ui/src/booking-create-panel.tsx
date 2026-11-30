import {
	type AvailabilityException,
	type Booking,
	clockMinutes,
	type FieldDefinition,
	type OpeningHoursRange,
	openingWindowsForDate,
} from '@booking-core/api-client';
import { CustomFieldValuesEditor, type ReferenceOption } from '@booking-core/custom-fields';
import {
	Button,
	DatePicker,
	Icon,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import {
	findOverlappingBlackout,
	fullDayUnavailableLabel,
	unavailableWindowsForDate,
} from './blackout';
import type { TimeRange } from './booking-occupancy';
import { findOverlappingBooking, isBlockingBooking } from './booking-occupancy';
import { toDateKey } from './calendar-navigation';
import { combineDateAndTimeAtOffset, siteDateKey, siteNow, siteTimeKey } from './site-time';

export interface BookingCreatePanelProps {
	children?: ReactNode;
	submitDisabled?: boolean;
	/** The range seeded by the grid's drag-to-select, as ISO start/end. */
	initialRange: TimeRange;
	/** The resource type's configured fields — drives the custom-field inputs. */
	fields: FieldDefinition[];
	values: Record<string, unknown>;
	onValuesChange: (values: Record<string, unknown>) => void;
	/** Field key -> error message, e.g. from a VALIDATION_FAILED response. */
	fieldErrors?: Record<string, string>;
	questionTitle?: string;
	questionDescription?: string;
	referenceOptions?: Record<string, ReferenceOption[]>;
	bookingsByDay: Map<string, Booking[]>;
	/** Defaults to any non-released status (not cancelled/rejected/expired/no_show). */
	isBlocking?: (booking: Booking) => boolean;
	/** Fired as the date/start/end fields are fine-tuned, so the grid's highlight can follow along. */
	onRangeChange: (range: TimeRange) => void;
	onSubmit: (range: TimeRange) => void;
	isSubmitting?: boolean;
	submitLabel?: ReactNode;
	submittingLabel?: ReactNode;
	/** A denial or error banner from the caller's own mutation, e.g. SLOT_TAKEN or BOOKING_DENIED reasons. */
	error?: ReactNode;
	dateLabel?: string;
	startTimeLabel?: string;
	endTimeLabel?: string;
	/** The site's real timezone offset (e.g. "+07:00") — the start/end this panel produces are written in it, not the viewer's browser timezone. See site-time.ts. */
	siteOffset?: string;
	/** The resource type's slot size — Start/End options step by this instead of a fixed 15 minutes. */
	stepMinutes?: number;
	/** Scoped exceptions: blackouts close ranges and extra openings extend weeklyHours. */
	blackoutDates?: AvailabilityException[];
	/** Effective weekly hours, extended by scoped extra openings. Omit to skip schedule checks. */
	weeklyHours?: OpeningHoursRange[];
	siteTimezone?: string;
}

const DEFAULT_STEP_MINUTES = 15;

export function buildTimeOptions(stepMinutes: number): string[] {
	return Array.from({ length: Math.floor((24 * 60) / stepMinutes) }, (_, index) => {
		const minutes = index * stepMinutes;
		return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
	});
}

function formatDuration(startTime: string, endTime: string): string {
	const toMinutes = (time: string) => {
		const [hours = 0, minutes = 0] = time.split(':').map(Number);
		return hours * 60 + minutes;
	};

	const diff = Math.max(toMinutes(endTime) - toMinutes(startTime), 0);
	return `${Math.floor(diff / 60)}h ${diff % 60}m`;
}

function TimeSelect({
	id,
	minTime,
	onValueChange,
	options,
	value,
}: {
	id?: string;
	/** Exclusive lower bound — e.g. the end-time select passes the current start time. */
	minTime?: string;
	onValueChange: (value: string) => void;
	options: string[];
	value: string;
}) {
	return (
		<Select onValueChange={(next) => next !== null && onValueChange(next)} value={value}>
			<SelectTrigger className='w-full' id={id}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent className='max-h-64'>
				{options.map((time) => (
					<SelectItem disabled={minTime !== undefined && time <= minTime} key={time} value={time}>
						{time}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** The time grid's drag-selection turns into this form — fine-tuned time range, date, and the resource type's custom fields. */
export function BookingCreatePanel({
	children,
	submitDisabled,
	initialRange,
	fields,
	values,
	onValuesChange,
	fieldErrors,
	questionTitle,
	questionDescription,
	referenceOptions,
	bookingsByDay,
	isBlocking = isBlockingBooking,
	onRangeChange,
	onSubmit,
	isSubmitting = false,
	submitLabel = 'Book',
	submittingLabel = 'Booking…',
	error,
	dateLabel = 'Date',
	startTimeLabel = 'Start',
	endTimeLabel = 'End',
	siteOffset = '+00:00',
	stepMinutes = DEFAULT_STEP_MINUTES,
	blackoutDates = [],
	weeklyHours,
	siteTimezone,
}: BookingCreatePanelProps) {
	const [date, setDate] = useState(() => siteDateKey(initialRange.start));
	const [startTime, setStartTime] = useState(() => siteTimeKey(initialRange.start));
	const [endTime, setEndTime] = useState(() => siteTimeKey(initialRange.end));
	const [overlapError, setOverlapError] = useState<string>();
	const timeOptions = buildTimeOptions(stepMinutes);
	const today = siteNow(siteOffset).dateKey;
	const isCalendarDateDisabled = (candidate: Date): boolean =>
		toDateKey(candidate) < today ||
		fullDayUnavailableLabel(
			unavailableWindowsForDate(toDateKey(candidate), blackoutDates, weeklyHours, siteTimezone),
		) !== undefined;

	// Re-dragging on the grid while this panel is already open should only
	// update the time/date fields — a genuinely fresh attempt gets a new
	// instance of this panel instead (the caller remounts it by key).
	useEffect(() => {
		setDate(siteDateKey(initialRange.start));
		setStartTime(siteTimeKey(initialRange.start));
		setEndTime(siteTimeKey(initialRange.end));
	}, [initialRange]);

	// Keep the grid's highlight following the date/start/end fields as the
	// user fine-tunes them here, rather than leaving it frozen at whatever
	// range the original drag produced.
	// biome-ignore lint/correctness/useExhaustiveDependencies: onRangeChange is a stable callback the caller owns, not state to resync on
	useEffect(() => {
		onRangeChange({
			start: combineDateAndTimeAtOffset(date, startTime, siteOffset),
			end: combineDateAndTimeAtOffset(date, endTime, siteOffset),
		});
	}, [date, startTime, endTime]);

	// The end-time select already excludes times at or before `startTime`, so
	// pushing the start time past the current end time would otherwise leave
	// it holding a value that's no longer a valid option — bump it forward.
	const handleStartTimeChange = (value: string) => {
		setStartTime(value);

		if (endTime <= value) {
			const nextIndex = timeOptions.indexOf(value) + 1;
			setEndTime(timeOptions[nextIndex] ?? value);
		}
	};

	const handleSubmit = () => {
		setOverlapError(undefined);
		const range = {
			start: combineDateAndTimeAtOffset(date, startTime, siteOffset),
			end: combineDateAndTimeAtOffset(date, endTime, siteOffset),
		};
		const overlapping = findOverlappingBooking(range, bookingsByDay.get(date) ?? [], isBlocking);

		if (overlapping) {
			setOverlapError('This time overlaps an existing booking.');
			return;
		}

		const blackout = findOverlappingBlackout(range, blackoutDates);
		if (blackout) {
			const reason = blackout.note ?? blackout.reasonCode;
			setOverlapError(
				reason ? `This time is unavailable: ${reason}` : 'This time overlaps a blackout.',
			);
			return;
		}

		if (
			weeklyHours &&
			!openingWindowsForDate(date, weeklyHours, blackoutDates, siteTimezone).some(
				(window) =>
					window.startMinutes <= clockMinutes(startTime) &&
					window.endMinutes >= clockMinutes(endTime) &&
					endTime > startTime,
			)
		) {
			setOverlapError('This time is outside opening hours. Choose an open time on the calendar.');
			return;
		}
		onSubmit(range);
	};

	return (
		<div className='flex flex-col gap-4'>
			<div className='flex items-end gap-2'>
				<div className='flex-1'>
					<span className='mb-1.5 block text-sm font-medium'>{startTimeLabel}</span>
					<TimeSelect
						onValueChange={handleStartTimeChange}
						options={timeOptions}
						value={startTime}
					/>
				</div>
				<Icon className='text-muted-foreground mb-2.5' name='ArrowRight' />
				<div className='flex-1'>
					<span className='mb-1.5 block text-sm font-medium'>{endTimeLabel}</span>
					<TimeSelect
						minTime={startTime}
						onValueChange={setEndTime}
						options={timeOptions}
						value={endTime}
					/>
				</div>
				<span className='text-muted-foreground mb-2.5 shrink-0 text-sm whitespace-nowrap'>
					{formatDuration(startTime, endTime)}
				</span>
			</div>

			<div>
				<span className='mb-1.5 block text-sm font-medium'>{dateLabel}</span>
				<DatePicker
					clearLabel='Clear'
					isDateDisabled={isCalendarDateDisabled}
					onValueChange={setDate}
					submitLabel='Apply'
					value={date}
				/>
			</div>

			{questionTitle && <h3 className='font-medium'>{questionTitle}</h3>}
			{questionDescription && (
				<p className='text-muted-foreground text-sm'>{questionDescription}</p>
			)}
			<CustomFieldValuesEditor
				errors={fieldErrors}
				fields={fields}
				onChange={onValuesChange}
				referenceOptions={referenceOptions}
				values={values}
			/>

			{children}
			{overlapError ? <p className='text-destructive text-sm'>{overlapError}</p> : null}
			{error}

			<Button disabled={isSubmitting || submitDisabled} onClick={handleSubmit} type='button'>
				<Icon isLoading={isSubmitting} name='CalendarCheck' />
				{isSubmitting ? submittingLabel : submitLabel}
			</Button>
		</div>
	);
}

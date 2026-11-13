import { useMemo, useState } from 'react';
import type { Locale } from 'react-day-picker';
import { enUS } from 'react-day-picker/locale';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { Popover, PopoverContent } from '../ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CalendarPickerTrigger } from './calendar-picker-trigger';
import { buildCalendarDate, formatCalendarDate, padNumber } from './calendar-picker-utils';
import { Icon } from './icon';

type Period = 'AM' | 'PM';

type Props = {
	className?: string;
	clearLabel: string;
	defaultTime?: string;
	disabled?: boolean;
	/** Defaults to `"Time"`. */
	hourLabel?: string;
	id?: string;
	/** Defaults to English (`react-day-picker`'s `enUS`). */
	locale?: Locale;
	/** Defaults to `"Minute"`. */
	minuteLabel?: string;
	onValueChange: (value: string) => void;
	/** Defaults to `"Period"`. */
	periodLabel?: string;
	placeholder?: string;
	submitLabel: string;
	/** Defaults to `"Time"`. */
	timeLabel?: string;
	value: string;
};

const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

const HOURS = Array.from({ length: 12 }, (_, index) => padNumber(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => padNumber(index));
const PERIODS: Period[] = ['AM', 'PM'];

function normalizeTime(value: string) {
	const [hour = '00', minute = '00', second = '00'] = value.split(':');

	return [
		normalizeTimePart(hour, 23),
		normalizeTimePart(minute, 59),
		normalizeTimePart(second, 59),
	].join(':');
}

function normalizeTimePart(value: string, max: number) {
	const numericValue = Number(value || 0);
	const safeValue = Number.isNaN(numericValue) ? 0 : Math.min(Math.max(numericValue, 0), max);

	return padNumber(safeValue);
}

function getTimeFromValue(value: string, defaultTime: string) {
	const match = DATE_TIME_PATTERN.exec(value.trim());

	if (!match) {
		return defaultTime;
	}

	return normalizeTime([match[4] ?? '00', match[5] ?? '00', match[6] ?? '00'].join(':'));
}

/** Converts a 24-hour `0-23` hour into the 12-hour hour + AM/PM period the time row displays. */
function to12Hour(hour24: number): { hour: string; period: Period } {
	const period: Period = hour24 >= 12 ? 'PM' : 'AM';
	const hour12 = hour24 % 12 || 12;

	return { hour: padNumber(hour12), period };
}

/** Converts a 12-hour hour + AM/PM period back into the 24-hour `HH` the picker's value stores. */
function to24Hour(hour12: string, period: Period) {
	const hour = Number(hour12) % 12;

	return padNumber(period === 'PM' ? hour + 12 : hour);
}

function getTimeParts(value: string, defaultTime: string) {
	const [hour, minute] = getTimeFromValue(value, defaultTime).split(':');

	return {
		...to12Hour(Number(hour)),
		minute,
	};
}

function parseDateTime(value: string) {
	const match = DATE_TIME_PATTERN.exec(value.trim());

	if (!match) {
		return undefined;
	}

	return buildCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function DateTimePicker({
	className,
	clearLabel,
	defaultTime = '00:00:00',
	disabled,
	hourLabel = 'Hour',
	id,
	locale = enUS,
	minuteLabel = 'Minute',
	onValueChange,
	periodLabel = 'Period',
	placeholder,
	submitLabel,
	timeLabel = 'Time',
	value,
}: Props) {
	const selectedDate = useMemo(() => parseDateTime(value), [value]);
	const selectedTimeParts = useMemo(() => getTimeParts(value, defaultTime), [defaultTime, value]);
	const [open, setOpen] = useState(false);
	const [draftDate, setDraftDate] = useState<Date | undefined>(selectedDate);
	const [draftTime, setDraftTime] = useState(selectedTimeParts);
	const [month, setMonth] = useState(() => selectedDate ?? new Date());

	const syncDraftFromValue = () => {
		setDraftDate(selectedDate);
		setDraftTime(selectedTimeParts);

		if (selectedDate) {
			setMonth(selectedDate);
		}
	};

	const handleDateSelect = (date: Date | undefined) => {
		if (!date) return;
		setDraftDate(date);
		setMonth(date);
	};

	const handleTimePartChange = (key: keyof typeof draftTime, nextValue: string) => {
		setDraftTime((currentTime) => ({ ...currentTime, [key]: nextValue }));
	};

	const handleApply = () => {
		if (!draftDate) {
			return;
		}

		const hour = to24Hour(draftTime.hour, draftTime.period);

		onValueChange(`${formatCalendarDate(draftDate)} ${hour}:${draftTime.minute}:00`);
		setOpen(false);
	};

	const handleClear = () => {
		setDraftDate(undefined);
		setDraftTime(getTimeParts('', defaultTime));
		onValueChange('');
		setOpen(false);
	};

	return (
		// While open, Base UI renders bare portal-anchor spans as siblings of the
		// trigger. This wrapper keeps them out of the consumer's layout container,
		// where utilities like `space-y-*` would margin them and shift the page.
		<div>
			<Popover
				onOpenChange={(nextOpen) => {
					if (nextOpen) {
						syncDraftFromValue();
					}

					setOpen(nextOpen);
				}}
				open={open}
			>
				<CalendarPickerTrigger
					className={className}
					clearLabel={clearLabel}
					disabled={disabled}
					id={id}
					onClear={handleClear}
					placeholder={placeholder}
					value={value}
				/>
				{/* `w-auto` (not the popover default `w-72`) so the popover sizes to
				 * its widest child instead of leaving empty space to the calendar's
				 * right — the three time selects are usually that widest child, so
				 * `Calendar`'s `fullWidth` stretches its day columns to match rather
				 * than staying at its own `w-fit` content width. `collisionAvoidance={{
				 * side: 'none' }}` keeps it below the trigger always — like
				 * `DatePicker` — instead of flipping to a side when there isn't room
				 * below; this popup is taller (calendar + time row), so it hit that
				 * flip more easily. */}
				<PopoverContent className='w-auto p-3' collisionAvoidance={{ side: 'none' }}>
					<Calendar
						fullWidth
						locale={locale}
						mode='single'
						month={month}
						onMonthChange={setMonth}
						onSelect={handleDateSelect}
						selected={draftDate}
					/>

					<div className='mt-3 grid gap-1.5 border-t pt-3'>
						<div className='text-xs/relaxed font-medium'>{timeLabel}</div>
						<div className='flex items-center justify-center gap-1.5'>
							<Select
								onValueChange={(nextValue) => nextValue && handleTimePartChange('hour', nextValue)}
								value={draftTime.hour}
							>
								<SelectTrigger aria-label={hourLabel} className='w-18'>
									<SelectValue placeholder='HH' />
								</SelectTrigger>
								<SelectContent>
									{HOURS.map((hour) => (
										<SelectItem key={hour} value={hour}>
											{hour}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<span className='text-muted-foreground text-center'>:</span>
							<Select
								onValueChange={(nextValue) =>
									nextValue && handleTimePartChange('minute', nextValue)
								}
								value={draftTime.minute}
							>
								<SelectTrigger aria-label={minuteLabel} className='w-18'>
									<SelectValue placeholder='MM' />
								</SelectTrigger>
								<SelectContent>
									{MINUTES.map((minute) => (
										<SelectItem key={minute} value={minute}>
											{minute}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Select
								onValueChange={(nextValue) =>
									nextValue && handleTimePartChange('period', nextValue)
								}
								value={draftTime.period}
							>
								<SelectTrigger aria-label={periodLabel} className='w-18'>
									<SelectValue placeholder='AM' />
								</SelectTrigger>
								<SelectContent>
									{PERIODS.map((period) => (
										<SelectItem key={period} value={period}>
											{period}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					<div className='mt-3 flex justify-end gap-2'>
						<Button disabled={!draftDate} onClick={handleApply} type='button'>
							<Icon name='Check' />
							{submitLabel}
						</Button>
					</div>
				</PopoverContent>
			</Popover>
		</div>
	);
}

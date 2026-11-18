import { useMemo, useState } from 'react';
import type { Locale } from 'react-day-picker';
import { enUS } from 'react-day-picker/locale';
import { Button } from '../ui/button';
import { Calendar } from '../ui/calendar';
import { Popover, PopoverContent } from '../ui/popover';
import { CalendarPickerTrigger } from './calendar-picker-trigger';
import { buildCalendarDate, formatCalendarDate } from './calendar-picker-utils';
import { Icon } from './icon';

type Props = {
	className?: string;
	clearLabel: string;
	disabled?: boolean;
	id?: string;
	/** A date the calendar should grey out and refuse to select, e.g. a past or blacked-out day. */
	isDateDisabled?: (date: Date) => boolean;
	/** Defaults to English (`react-day-picker`'s `enUS`). */
	locale?: Locale;
	onValueChange: (value: string) => void;
	placeholder?: string;
	submitLabel: string;
	value: string;
};

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(value: string) {
	const match = DATE_PATTERN.exec(value.trim());

	if (!match) {
		return undefined;
	}

	return buildCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** `DateTimePicker`'s date-only counterpart — a calendar with no time-of-day input. */
export function DatePicker({
	className,
	clearLabel,
	disabled,
	id,
	isDateDisabled,
	locale = enUS,
	onValueChange,
	placeholder,
	submitLabel,
	value,
}: Props) {
	const selectedDate = useMemo(() => parseDate(value), [value]);
	const [open, setOpen] = useState(false);
	const [draftDate, setDraftDate] = useState<Date | undefined>(selectedDate);
	const [month, setMonth] = useState(() => selectedDate ?? new Date());

	const handleDateSelect = (date: Date | undefined) => {
		if (!date) return;
		setDraftDate(date);
		setMonth(date);
	};

	const handleApply = () => {
		if (!draftDate) {
			return;
		}

		onValueChange(formatCalendarDate(draftDate));
		setOpen(false);
	};

	const handleClear = () => {
		setDraftDate(undefined);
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
						setDraftDate(selectedDate);

						if (selectedDate) {
							setMonth(selectedDate);
						}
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
				 * its content instead of leaving empty space to the calendar's
				 * right. `fullWidth` stretches the day columns to match that content
				 * width (currently just the `Apply` row) rather than the calendar's
				 * own `w-fit` size, for consistency with `DateTimePicker`. */}
				<PopoverContent className='w-auto p-3'>
					<Calendar
						disabled={isDateDisabled}
						fullWidth
						locale={locale}
						mode='single'
						month={month}
						onMonthChange={setMonth}
						onSelect={handleDateSelect}
						selected={draftDate}
					/>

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

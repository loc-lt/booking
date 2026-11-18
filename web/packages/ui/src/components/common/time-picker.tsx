import { cn } from 'cn';
import { useMemo, useState } from 'react';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { padNumber } from './calendar-picker-utils';
import { Icon } from './icon';

export type TimePeriod = 'AM' | 'PM';

export type TimeParts = {
	hour: string;
	minute: string;
	period: TimePeriod;
};

const HOURS = Array.from({ length: 12 }, (_, index) => padNumber(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => padNumber(index));
const PERIODS: TimePeriod[] = ['AM', 'PM'];

function normalizePart(value: string, max: number) {
	const numericValue = Number(value || 0);
	const safeValue = Number.isNaN(numericValue) ? 0 : Math.min(Math.max(numericValue, 0), max);

	return padNumber(safeValue);
}

export function timePartsFrom24(value: string): TimeParts {
	const [rawHour = '00', rawMinute = '00'] = value.split(':');
	const hour24 = Number(normalizePart(rawHour, 23));
	const period: TimePeriod = hour24 >= 12 ? 'PM' : 'AM';

	return {
		hour: padNumber(hour24 % 12 || 12),
		minute: normalizePart(rawMinute, 59),
		period,
	};
}

export function timePartsTo24(value: TimeParts) {
	const hour = Number(value.hour) % 12;
	const hour24 = value.period === 'PM' ? hour + 12 : hour;

	return `${padNumber(hour24)}:${value.minute}`;
}

export function TimeSelectFields({
	hourLabel = 'Hour',
	minuteLabel = 'Minute',
	onValueChange,
	periodLabel = 'Period',
	value,
}: {
	hourLabel?: string;
	minuteLabel?: string;
	onValueChange: (value: TimeParts) => void;
	periodLabel?: string;
	value: TimeParts;
}) {
	const updatePart = (key: keyof TimeParts, nextValue: string) => {
		onValueChange({ ...value, [key]: nextValue });
	};

	return (
		<div className='flex items-center justify-center gap-1.5'>
			<Select onValueChange={(next) => next && updatePart('hour', next)} value={value.hour}>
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
			<Select onValueChange={(next) => next && updatePart('minute', next)} value={value.minute}>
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
			<Select onValueChange={(next) => next && updatePart('period', next)} value={value.period}>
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
	);
}

type Props = {
	className?: string;
	disabled?: boolean;
	hourLabel?: string;
	id?: string;
	minuteLabel?: string;
	onValueChange: (value: string) => void;
	periodLabel?: string;
	submitLabel?: string;
	value: string;
};

export function TimePicker({
	className,
	disabled,
	hourLabel,
	id,
	minuteLabel,
	onValueChange,
	periodLabel,
	submitLabel = 'Apply',
	value,
}: Props) {
	const selectedParts = useMemo(() => timePartsFrom24(value), [value]);
	const [draft, setDraft] = useState(selectedParts);
	const [open, setOpen] = useState(false);

	return (
		<div>
			<Popover
				onOpenChange={(nextOpen) => {
					if (nextOpen) setDraft(selectedParts);
					setOpen(nextOpen);
				}}
				open={open}
			>
				<PopoverTrigger
					render={
						<Button
							className={cn(
								'bg-input/20 dark:bg-input/30 h-8 w-full justify-between px-2 text-left font-normal',
								className,
							)}
							disabled={disabled}
							id={id}
							type='button'
							variant='outline'
						>
							<span>{`${selectedParts.hour}:${selectedParts.minute} ${selectedParts.period}`}</span>
							<Icon className='text-muted-foreground' name='Clock3' />
						</Button>
					}
				/>
				<PopoverContent align='start' className='w-auto p-3'>
					<TimeSelectFields
						hourLabel={hourLabel}
						minuteLabel={minuteLabel}
						onValueChange={setDraft}
						periodLabel={periodLabel}
						value={draft}
					/>
					<div className='mt-3 flex justify-end'>
						<Button
							onClick={() => {
								onValueChange(timePartsTo24(draft));
								setOpen(false);
							}}
							type='button'
						>
							<Icon name='Check' />
							{submitLabel}
						</Button>
					</div>
				</PopoverContent>
			</Popover>
		</div>
	);
}

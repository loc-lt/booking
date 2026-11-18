import { cn } from 'cn';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import * as React from 'react';
import {
	type ChevronProps,
	type DayButton,
	DayPicker,
	getDefaultClassNames,
	type Locale,
	type RootProps,
	type WeekNumberProps,
} from 'react-day-picker';
import { Button, buttonVariants } from './button';

// `DayButton` needs `locale` from `Calendar`'s props, but DayPicker's
// `components` map calls it with only the day-button props it defines
// itself — a context avoids redeclaring the component (and losing its
// state) on every `Calendar` render just to close over that one value.
const CalendarLocaleContext = React.createContext<Partial<Locale> | undefined>(undefined);

function CalendarChevron({ className, orientation, ...props }: ChevronProps) {
	if (orientation === 'left') {
		return <ChevronLeftIcon className={cn('size-4', className)} {...props} />;
	}

	if (orientation === 'right') {
		return <ChevronRightIcon className={cn('size-4', className)} {...props} />;
	}

	return <ChevronDownIcon className={cn('size-4', className)} {...props} />;
}

function CalendarRoot({ className, rootRef, ...props }: RootProps) {
	return <div className={cn(className)} data-slot='calendar' ref={rootRef} {...props} />;
}

function CalendarWeekNumber({ children, ...props }: WeekNumberProps) {
	return (
		<td {...props}>
			<div className='flex size-(--cell-size) items-center justify-center text-center'>
				{children}
			</div>
		</td>
	);
}

function CalendarDayButtonSlot(props: React.ComponentProps<typeof DayButton>) {
	const locale = React.useContext(CalendarLocaleContext);
	return <CalendarDayButton locale={locale} {...props} />;
}

/** Matcher for the Mon–Sun week containing `anchor` — matches this calendar's default `weekStartsOn={1}`. */
function isInWeekOf(anchor: Date): (date: Date) => boolean {
	const daysSinceMonday = (anchor.getDay() + 6) % 7;
	const start = new Date(anchor);
	start.setHours(0, 0, 0, 0);
	start.setDate(anchor.getDate() - daysSinceMonday);
	const end = new Date(start);
	end.setDate(start.getDate() + 7);
	return (date) => date >= start && date < end;
}

function Calendar({
	className,
	classNames,
	showOutsideDays = true,
	captionLayout = 'label',
	buttonVariant = 'ghost',
	locale,
	formatters,
	components,
	fullWidth = false,
	highlightCurrentWeek = false,
	weekStartsOn = 1,
	modifiers,
	...props
}: React.ComponentProps<typeof DayPicker> & {
	buttonVariant?: React.ComponentProps<typeof Button>['variant'];
	/**
	 * Stretches the grid to fill its container's width, so day columns justify
	 * evenly across it, instead of the default compact width sized to fit
	 * `--cell-size` — useful for a calendar that's the sole content of a
	 * full-width card (e.g. a page sidebar) rather than a popover.
	 */
	fullWidth?: boolean;
	/** Tints every day in the selected day's Mon–Sun week, a step lighter than the selected cell itself. Falls back to today's week when nothing's selected. */
	highlightCurrentWeek?: boolean;
}) {
	const defaultClassNames = getDefaultClassNames();
	// `selected` only exists on single/range/multi variants of `DayPickerProps`,
	// not the no-selection-mode one — read it loosely rather than destructuring,
	// so this still type-checks against the full union.
	const selected = (props as { selected?: unknown }).selected;
	const weekAnchor = selected instanceof Date ? selected : new Date();

	return (
		<CalendarLocaleContext value={locale}>
			<DayPicker
				captionLayout={captionLayout}
				className={cn(
					'group/calendar bg-background p-2 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(7)] in-data-[slot=card-content]:bg-transparent in-data-[slot=popover-content]:bg-transparent',
					String.raw`rtl:**:[.rdp-button\_next>svg]:rotate-180`,
					String.raw`rtl:**:[.rdp-button\_previous>svg]:rotate-180`,
					className,
				)}
				classNames={{
					button_next: cn(
						buttonVariants({ variant: buttonVariant }),
						'size-(--cell-size) p-0 select-none aria-disabled:opacity-50',
						defaultClassNames.button_next,
					),
					button_previous: cn(
						buttonVariants({ variant: buttonVariant }),
						'size-(--cell-size) p-0 select-none aria-disabled:opacity-50',
						defaultClassNames.button_previous,
					),
					caption_label: cn(
						'font-medium select-none',
						captionLayout === 'label'
							? 'text-sm'
							: '[&>svg]:text-muted-foreground flex items-center gap-1 rounded-(--cell-radius) text-sm [&>svg]:size-3.5',
						defaultClassNames.caption_label,
					),
					day: cn(
						'group/day relative aspect-square h-full w-full rounded-(--cell-radius) p-0 text-center select-none [&:last-child[data-selected=true]_button]:rounded-r-(--cell-radius)',
						props.showWeekNumber
							? '[&:nth-child(2)[data-selected=true]_button]:rounded-l-(--cell-radius)'
							: '[&:first-child[data-selected=true]_button]:rounded-l-(--cell-radius)',
						defaultClassNames.day,
					),
					disabled: cn('text-muted-foreground opacity-50', defaultClassNames.disabled),
					dropdown: cn('bg-popover absolute inset-0 opacity-0', defaultClassNames.dropdown),
					dropdown_root: cn('relative rounded-(--cell-radius)', defaultClassNames.dropdown_root),
					dropdowns: cn(
						'flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium',
						defaultClassNames.dropdowns,
					),
					hidden: cn('invisible', defaultClassNames.hidden),
					month: cn('flex w-full flex-col gap-4', defaultClassNames.month),
					month_caption: cn(
						'flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)',
						defaultClassNames.month_caption,
					),
					month_grid: cn('w-full border-collapse', defaultClassNames.month_grid),
					months: cn('relative flex flex-col gap-4 md:flex-row', defaultClassNames.months),
					nav: cn(
						'absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1',
						defaultClassNames.nav,
					),
					outside: cn(
						'text-muted-foreground aria-selected:text-muted-foreground',
						defaultClassNames.outside,
					),
					range_end: cn(
						'bg-muted after:bg-muted relative isolate z-0 rounded-r-(--cell-radius) after:absolute after:inset-y-0 after:left-0 after:w-4',
						defaultClassNames.range_end,
					),
					range_middle: cn('rounded-none', defaultClassNames.range_middle),
					range_start: cn(
						'bg-muted after:bg-muted relative isolate z-0 rounded-l-(--cell-radius) after:absolute after:inset-y-0 after:right-0 after:w-4',
						defaultClassNames.range_start,
					),
					root: cn(fullWidth ? 'w-full' : 'w-fit', defaultClassNames.root),
					// When the current week is already highlighted, the bar owns every
					// day's shape and fill — this rule would otherwise force today's
					// cell back to a rounded square, breaking the bar on whichever one
					// day isn't also the selected one.
					today: highlightCurrentWeek
						? undefined
						: cn(
								'bg-muted text-foreground rounded-(--cell-radius) data-[selected=true]:bg-transparent',
								defaultClassNames.today,
							),
					week: cn('mt-2 flex w-full', defaultClassNames.week),
					week_number: cn(
						'text-muted-foreground text-[0.8rem] select-none',
						defaultClassNames.week_number,
					),
					week_number_header: cn(
						'w-(--cell-size) select-none',
						defaultClassNames.week_number_header,
					),
					weekday: cn(
						'text-muted-foreground flex-1 rounded-(--cell-radius) text-[0.8rem] font-normal select-none',
						defaultClassNames.weekday,
					),
					weekdays: cn('flex', defaultClassNames.weekdays),
					...classNames,
				}}
				components={{
					Chevron: CalendarChevron,
					DayButton: CalendarDayButtonSlot,
					Root: CalendarRoot,
					WeekNumber: CalendarWeekNumber,
					...components,
				}}
				formatters={{
					formatMonthDropdown: (date) => date.toLocaleString(locale?.code, { month: 'short' }),
					...formatters,
				}}
				locale={locale}
				modifiers={{
					...(highlightCurrentWeek ? { currentWeek: isInWeekOf(weekAnchor) } : undefined),
					...modifiers,
				}}
				showOutsideDays={showOutsideDays}
				weekStartsOn={weekStartsOn}
				{...props}
			/>
		</CalendarLocaleContext>
	);
}

function CalendarDayButton({
	className,
	day,
	modifiers,
	locale,
	children,
	...props
}: React.ComponentProps<typeof DayButton> & { locale?: Partial<Locale> }) {
	const defaultClassNames = getDefaultClassNames();

	const ref = React.useRef<HTMLButtonElement>(null);
	React.useEffect(() => {
		if (modifiers.focused) ref.current?.focus();
	}, [modifiers.focused]);

	// Every day in the highlighted week keeps the secondary fill — today/selected
	// included, so the bar reads as one continuous strip with no gap. A selected
	// single day's own accent badge is a separate, smaller, fully-rounded layer
	// drawn on top of that fill (see the inner `span` below), so it never has to
	// fight the bar's flat/start/end shape for its own corners.
	const weekday = day.date.getDay();
	const isSelectedSingle =
		modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle;

	return (
		<Button
			className={cn(
				'data-[current-week-end=true]:bg-secondary data-[current-week-middle=true]:bg-secondary data-[current-week-start=true]:bg-secondary data-[range-end=true]:bg-primary data-[range-middle=true]:bg-muted data-[range-start=true]:bg-primary data-[range-end=true]:text-primary-foreground data-[range-middle=true]:text-foreground data-[range-start=true]:text-primary-foreground data-[range-end=true]:hover:bg-primary! data-[range-middle=true]:hover:bg-muted! data-[range-start=true]:hover:bg-primary! data-[range-end=true]:hover:text-primary-foreground! data-[range-middle=true]:hover:text-foreground! data-[range-start=true]:hover:text-primary-foreground! dark:hover:text-foreground relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 data-[current-week-end=true]:rounded-l-none data-[current-week-end=true]:rounded-r-(--cell-radius) data-[current-week-middle=true]:rounded-none data-[current-week-start=true]:rounded-l-(--cell-radius) data-[current-week-start=true]:rounded-r-none data-[range-end=true]:rounded-(--cell-radius) data-[range-end=true]:rounded-r-(--cell-radius) data-[range-middle=true]:rounded-none data-[range-start=true]:rounded-(--cell-radius) data-[range-start=true]:rounded-l-(--cell-radius) [&>span]:text-xs [&>span]:opacity-70',
				defaultClassNames.day,
				className,
			)}
			data-current-week-end={modifiers.currentWeek && weekday === 0}
			data-current-week-middle={modifiers.currentWeek && weekday !== 1 && weekday !== 0}
			data-current-week-start={modifiers.currentWeek && weekday === 1}
			data-day={day.date.toLocaleDateString(locale?.code)}
			data-range-end={modifiers.range_end}
			data-range-middle={modifiers.range_middle}
			data-range-start={modifiers.range_start}
			data-selected-single={isSelectedSingle}
			ref={ref}
			size='icon'
			variant='ghost'
			{...props}
		>
			{isSelectedSingle ? (
				<span className='bg-primary text-primary-foreground absolute inset-0 flex items-center justify-center rounded-(--cell-radius)'>
					{children}
				</span>
			) : (
				children
			)}
		</Button>
	);
}

export { Calendar, CalendarDayButton };

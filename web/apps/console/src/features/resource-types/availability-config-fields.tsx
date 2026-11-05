import type { AvailabilityConfig, BlackoutDate } from '@booking-core/api-client';
import { Button, DatePicker, IconButton, Input, Label } from '@booking-core/ui';

export const DEFAULT_AVAILABILITY_CONFIG: AvailabilityConfig = {
	slotMinutes: 30,
	bufferMinutes: 0,
	blackoutDates: [],
};

const EMPTY_BLACKOUT: BlackoutDate = { label: '', startDate: '', endDate: '' };

/** How search slices this resource type's free time into bookable slots, and the gap required between bookings — a phone booth might use 15-minute slots with no gap, a sports court 60-minute ones with a 15-minute turnaround (docs/domain/booking.md's pipeline step 2). */
export function AvailabilityConfigFields({
	value,
	onChange,
	idPrefix,
}: {
	value: AvailabilityConfig;
	onChange: (next: AvailabilityConfig) => void;
	idPrefix: string;
}) {
	const blackoutDates = value.blackoutDates ?? [];

	function updateBlackout(index: number, patch: Partial<BlackoutDate>) {
		onChange({
			...value,
			blackoutDates: blackoutDates.map((blackout, i) =>
				i === index ? { ...blackout, ...patch } : blackout,
			),
		});
	}

	function removeBlackout(index: number) {
		onChange({ ...value, blackoutDates: blackoutDates.filter((_, i) => i !== index) });
	}

	return (
		<div className='space-y-4'>
			<div className='grid grid-cols-2 gap-4'>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor={`${idPrefix}-slot-minutes`}>Slot size (minutes)</Label>
					<Input
						id={`${idPrefix}-slot-minutes`}
						type='number'
						min={5}
						step={5}
						value={value.slotMinutes}
						onChange={(e) => onChange({ ...value, slotMinutes: Number(e.target.value) })}
					/>
				</div>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor={`${idPrefix}-buffer-minutes`}>Buffer (minutes)</Label>
					<Input
						id={`${idPrefix}-buffer-minutes`}
						type='number'
						min={0}
						step={5}
						value={value.bufferMinutes ?? 0}
						onChange={(e) => onChange({ ...value, bufferMinutes: Number(e.target.value) })}
					/>
				</div>
			</div>

			<div className='space-y-2'>
				<p className='text-sm font-medium'>Blackout dates</p>
				{blackoutDates.map((blackout, index) => (
					// Rows have no stable id of their own (dates can change freely
					// while editing) — index is fine since rows are only ever
					// appended/removed, never reordered.
					// biome-ignore lint/suspicious/noArrayIndexKey: see above
					<div className='grid grid-cols-[1fr_10rem_10rem_2rem] items-end gap-4' key={index}>
						<div className='min-w-0 space-y-1'>
							<Label htmlFor={`${idPrefix}-blackout-${index}-label`}>Label</Label>
							<Input
								id={`${idPrefix}-blackout-${index}-label`}
								placeholder='e.g. Christmas Day'
								value={blackout.label}
								onChange={(e) => updateBlackout(index, { label: e.target.value })}
							/>
						</div>
						<div className='min-w-0 space-y-1'>
							<Label htmlFor={`${idPrefix}-blackout-${index}-start`}>From</Label>
							<DatePicker
								className='w-full'
								clearLabel='Clear'
								id={`${idPrefix}-blackout-${index}-start`}
								onValueChange={(startDate) => updateBlackout(index, { startDate })}
								submitLabel='Apply'
								value={blackout.startDate}
							/>
						</div>
						<div className='min-w-0 space-y-1'>
							<Label htmlFor={`${idPrefix}-blackout-${index}-end`}>To</Label>
							<DatePicker
								className='w-full'
								clearLabel='Clear'
								id={`${idPrefix}-blackout-${index}-end`}
								onValueChange={(endDate) => updateBlackout(index, { endDate })}
								submitLabel='Apply'
								value={blackout.endDate}
							/>
						</div>
						<IconButton
							icon='Trash'
							label='Remove blackout date'
							onClick={() => removeBlackout(index)}
							variant='ghost'
						/>
					</div>
				))}
				<Button
					type='button'
					variant='outline'
					size='sm'
					onClick={() => onChange({ ...value, blackoutDates: [...blackoutDates, EMPTY_BLACKOUT] })}
				>
					Add blackout date
				</Button>
			</div>
		</div>
	);
}

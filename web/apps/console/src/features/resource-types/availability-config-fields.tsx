import type { AvailabilityConfig } from '@booking-core/api-client';
import { Input, Label } from '@booking-core/ui';

export const DEFAULT_AVAILABILITY_CONFIG: AvailabilityConfig = {
	slotMinutes: 30,
	bufferMinutes: 0,
};

/**
 * How search slices this resource type's free time into bookable slots, and
 * the gap required between bookings — a phone booth might use 15-minute
 * slots with no gap, a sports court 60-minute ones with a 15-minute
 * turnaround (docs/domain/booking.md's pipeline step 2).
 *
 * Blackout dates used to be edited here too, as part of this same config —
 * they're now `AvailabilityException`s, scoped to a site or a single
 * resource rather than a whole resource type, with their own CRUD endpoints
 * (`/availability-exceptions`). There's no console screen for managing them
 * yet — see docs/drift-report.html's D8 finding; it needs its own screen,
 * not a corner of this form.
 */
export function AvailabilityConfigFields({
	value,
	onChange,
	idPrefix,
}: {
	value: AvailabilityConfig;
	onChange: (next: AvailabilityConfig) => void;
	idPrefix: string;
}) {
	return (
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
	);
}

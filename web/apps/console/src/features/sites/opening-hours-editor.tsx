import {
	type OpeningHoursRange,
	type SetOpeningHoursRequest,
	schemas,
} from '@booking-core/api-client';
import { Button, Icon, IconButton, Label, TimePicker } from '@booking-core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const hoursSchema = schemas.setSiteHoursBody.superRefine((value, context) => {
	for (const [index, range] of value.weekly.entries()) {
		if (range.opens >= range.closes) {
			context.addIssue({
				code: 'custom',
				message: 'Closing time must be after opening time.',
				path: ['weekly', index, 'closes'],
			});
		}
	}

	const rangesByDay = new Map<number, Array<OpeningHoursRange & { index: number }>>();
	for (const [index, range] of value.weekly.entries()) {
		const ranges = rangesByDay.get(range.weekday) ?? [];
		ranges.push({ ...range, index });
		rangesByDay.set(range.weekday, ranges);
	}

	for (const [weekday, ranges] of rangesByDay) {
		const sortedRanges = ranges.sort((a, b) => a.opens.localeCompare(b.opens));
		for (const [index, range] of sortedRanges.entries()) {
			const previous = sortedRanges[index - 1];
			if (!previous || range.opens >= previous.closes) continue;

			context.addIssue({
				code: 'custom',
				message: `${DAYS[weekday] ?? 'Day'} ranges cannot overlap.`,
				path: ['weekly', range.index, 'opens'],
			});
		}
	}
});

function sortedHours(weekly: OpeningHoursRange[]): OpeningHoursRange[] {
	return [...weekly].sort((a, b) => a.weekday - b.weekday || a.opens.localeCompare(b.opens));
}

export function OpeningHoursEditor({
	weekly,
	onSave,
	isSaving,
	error,
}: {
	weekly: OpeningHoursRange[];
	onSave: (value: SetOpeningHoursRequest) => void;
	isSaving: boolean;
	error?: string;
}) {
	const {
		control,
		register,
		handleSubmit,
		reset,
		formState: { errors, isDirty },
	} = useForm<SetOpeningHoursRequest>({
		resolver: zodResolver(hoursSchema),
		defaultValues: { weekly: sortedHours(weekly) },
	});
	const { fields, append, remove } = useFieldArray({ control, name: 'weekly' });

	useEffect(() => {
		reset({ weekly: sortedHours(weekly) });
	}, [reset, weekly]);

	return (
		<form className='flex flex-col gap-4' onSubmit={handleSubmit(onSave)}>
			<div className='flex flex-col gap-3'>
				{DAYS.map((day, weekday) => {
					const dayFields = fields
						.map((field, index) => ({ field, index }))
						.filter(({ field }) => field.weekday === weekday);
					const dayError = dayFields
						.map(
							({ index }) =>
								errors.weekly?.[index]?.opens?.message ?? errors.weekly?.[index]?.closes?.message,
						)
						.find(Boolean);
					return (
						<div className='grid gap-2 rounded-lg border p-3 sm:grid-cols-[7rem_1fr]' key={day}>
							<div className='flex items-center justify-between gap-2 sm:block'>
								<p className='text-sm font-medium'>{day}</p>
								{dayFields.length === 0 && (
									<span className='text-muted-foreground text-xs'>Closed</span>
								)}
							</div>
							<div className='flex flex-col gap-2'>
								{dayFields.map(({ field, index }) => (
									<div className='flex items-end gap-2' key={field.id}>
										<input
											type='hidden'
											{...register(`weekly.${index}.weekday`, { valueAsNumber: true })}
										/>
										<div className='min-w-0 flex-1 space-y-1'>
											<Label className='sr-only' htmlFor={`hours-${field.id}-opens`}>
												{day} opens
											</Label>
											<Controller
												control={control}
												name={`weekly.${index}.opens`}
												render={({ field: timeField }) => (
													<TimePicker
														id={`hours-${field.id}-opens`}
														onValueChange={timeField.onChange}
														value={timeField.value}
													/>
												)}
											/>
										</div>
										<span className='pb-2 text-sm'>to</span>
										<div className='min-w-0 flex-1 space-y-1'>
											<Label className='sr-only' htmlFor={`hours-${field.id}-closes`}>
												{day} closes
											</Label>
											<Controller
												control={control}
												name={`weekly.${index}.closes`}
												render={({ field: timeField }) => (
													<TimePicker
														id={`hours-${field.id}-closes`}
														onValueChange={timeField.onChange}
														value={timeField.value}
													/>
												)}
											/>
										</div>
										<IconButton
											icon='Trash'
											label={`Remove ${day} range`}
											onClick={() => remove(index)}
											type='button'
										/>
									</div>
								))}
								{dayError && <p className='text-destructive text-sm'>{dayError}</p>}
								<Button
									className='w-fit'
									onClick={() => append({ weekday, opens: '09:00', closes: '17:00' })}
									size='sm'
									type='button'
									variant='outline'
								>
									<Icon name='Plus' /> Add range
								</Button>
							</div>
						</div>
					);
				})}
			</div>

			{errors.weekly?.message && (
				<p className='text-destructive text-sm'>{errors.weekly.message}</p>
			)}
			{error && <p className='text-destructive text-sm'>{error}</p>}
			<div>
				<Button disabled={isSaving || !isDirty} type='submit'>
					<Icon isLoading={isSaving} name='Save' />
					{isSaving ? 'Saving…' : 'Save hours'}
				</Button>
			</div>
		</form>
	);
}

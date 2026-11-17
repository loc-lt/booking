import {
	Button,
	DateTimePicker,
	Icon,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

export interface BlackoutScopeOption {
	value: string;
	label: string;
}

const formSchema = z
	.object({
		scopeKind: z.enum(['site', 'resource']),
		targetId: z.string().min(1, 'Choose what this blackout applies to.'),
		start: z.string().min(1, 'Pick when the blackout starts.'),
		end: z.string().min(1, 'Pick when the blackout ends.'),
		note: z.string(),
	})
	// Both pickers emit `YYYY-MM-DD HH:MM:SS`, so string order is time order.
	.refine((values) => !values.start || !values.end || values.end > values.start, {
		message: 'End must be after start.',
		path: ['end'],
	});

export type BlackoutFormValues = z.infer<typeof formSchema>;

/**
 * Creates one `block` availability exception (docs/domain/booking.md): a
 * clock-time range during which the whole site or one resource can't be
 * booked. Start/end are the site's local wall-clock time; the page converts
 * them to the API's offset timestamps.
 */
export function BlackoutForm({
	siteOptions,
	resourceOptions,
	defaultSiteId,
	onSubmit,
	isSubmitting,
	submitError,
}: {
	siteOptions: BlackoutScopeOption[];
	resourceOptions: BlackoutScopeOption[];
	defaultSiteId: string;
	onSubmit: (values: BlackoutFormValues) => void;
	isSubmitting: boolean;
	submitError?: string;
}) {
	const {
		control,
		register,
		handleSubmit,
		setValue,
		watch,
		formState: { errors },
	} = useForm<BlackoutFormValues>({
		resolver: zodResolver(formSchema),
		defaultValues: {
			scopeKind: 'site',
			targetId: defaultSiteId,
			start: '',
			end: '',
			note: '',
		},
	});
	const scopeKind = watch('scopeKind');
	const targetOptions = scopeKind === 'site' ? siteOptions : resourceOptions;

	return (
		<form className='flex flex-col gap-4' onSubmit={handleSubmit(onSubmit)}>
			<div className='grid grid-cols-2 gap-4'>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor='blackout-scope-kind'>Applies to</Label>
					<Controller
						control={control}
						name='scopeKind'
						render={({ field }) => (
							<Select
								onValueChange={(next) => {
									if (next !== 'site' && next !== 'resource') return;
									field.onChange(next);
									const nextOptions = next === 'site' ? siteOptions : resourceOptions;
									setValue('targetId', nextOptions[0]?.value ?? '', {
										shouldDirty: true,
										shouldValidate: true,
									});
								}}
								value={field.value}
							>
								<SelectTrigger className='w-full' id='blackout-scope-kind'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value='site'>Site</SelectItem>
									<SelectItem value='resource'>Specific resource</SelectItem>
								</SelectContent>
							</Select>
						)}
					/>
				</div>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor='blackout-target'>{scopeKind === 'site' ? 'Site' : 'Resource'}</Label>
					<Controller
						control={control}
						name='targetId'
						render={({ field }) => (
							<Select onValueChange={field.onChange} value={field.value}>
								<SelectTrigger className='w-full' id='blackout-target'>
									<SelectValue placeholder={`Select a ${scopeKind}`} />
								</SelectTrigger>
								<SelectContent>
									{targetOptions.map((option) => (
										<SelectItem key={option.value} value={option.value}>
											{option.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}
					/>
					{errors.targetId && <p className='text-destructive text-sm'>{errors.targetId.message}</p>}
				</div>
			</div>

			<div className='grid grid-cols-2 gap-4'>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor='blackout-start'>From</Label>
					<Controller
						control={control}
						name='start'
						render={({ field }) => (
							<DateTimePicker
								className='w-full'
								clearLabel='Clear'
								id='blackout-start'
								onValueChange={field.onChange}
								submitLabel='Apply'
								value={field.value}
							/>
						)}
					/>
					{errors.start && <p className='text-destructive text-sm'>{errors.start.message}</p>}
				</div>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor='blackout-end'>To</Label>
					<Controller
						control={control}
						name='end'
						render={({ field }) => (
							<DateTimePicker
								className='w-full'
								clearLabel='Clear'
								id='blackout-end'
								onValueChange={field.onChange}
								submitLabel='Apply'
								value={field.value}
							/>
						)}
					/>
					{errors.end && <p className='text-destructive text-sm'>{errors.end.message}</p>}
				</div>
			</div>

			<div className='min-w-0 space-y-1'>
				<Label htmlFor='blackout-note'>Note (optional)</Label>
				<Input id='blackout-note' placeholder='e.g. HVAC replacement' {...register('note')} />
			</div>

			{submitError && <p className='text-destructive text-sm'>{submitError}</p>}

			<div>
				<Button disabled={isSubmitting} type='submit'>
					<Icon isLoading={isSubmitting} name='Plus' />
					{isSubmitting ? 'Saving…' : 'Add blackout'}
				</Button>
			</div>
		</form>
	);
}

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
		kind: z.enum(['block', 'open']),
		scopeKind: z.enum(['site', 'site_resource_type', 'resource']),
		siteId: z.string(),
		resourceTypeId: z.string(),
		resourceId: z.string(),
		start: z.string().min(1, 'Pick a start date and time.'),
		end: z.string().min(1, 'Pick an end date and time.'),
		note: z.string(),
	})
	.superRefine((values, context) => {
		if (
			(values.scopeKind === 'site' || values.scopeKind === 'site_resource_type') &&
			!values.siteId
		) {
			context.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Choose a site.',
				path: ['siteId'],
			});
		}
		if (values.scopeKind === 'site_resource_type' && !values.resourceTypeId) {
			context.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Choose a resource type.',
				path: ['resourceTypeId'],
			});
		}
		if (values.scopeKind === 'resource' && !values.resourceId) {
			context.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Choose a resource.',
				path: ['resourceId'],
			});
		}
	})
	// Both pickers emit `YYYY-MM-DD HH:MM:SS`, so string order is time order.
	.refine((values) => !values.start || !values.end || values.end > values.start, {
		message: 'End must be after start.',
		path: ['end'],
	});

export type BlackoutFormValues = z.infer<typeof formSchema>;

/**
 * Creates a block or extra-opening availability exception (docs/domain/booking.md): a
 * clock-time range that closes or opens a whole site, one resource type at that site,
 * or one resource. Start/end are the site's local wall-clock
 * time; the page converts them to the API's offset timestamps.
 */
export function BlackoutForm({
	siteOptions,
	resourceTypeOptions,
	resourceOptions,
	defaultSiteId,
	onSubmit,
	isSubmitting,
	submitError,
}: {
	siteOptions: BlackoutScopeOption[];
	resourceTypeOptions: BlackoutScopeOption[];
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
			kind: 'block',
			scopeKind: 'site',
			siteId: defaultSiteId,
			resourceTypeId: resourceTypeOptions[0]?.value ?? '',
			resourceId: resourceOptions[0]?.value ?? '',
			start: '',
			end: '',
			note: '',
		},
	});
	const scopeKind = watch('scopeKind');
	const kind = watch('kind');

	return (
		<form className='flex flex-col gap-4' onSubmit={handleSubmit(onSubmit)}>
			<div className='space-y-1'>
				<Label htmlFor='exception-kind'>Schedule change</Label>
				<Controller
					control={control}
					name='kind'
					render={({ field }) => (
						<Select value={field.value} onValueChange={field.onChange}>
							<SelectTrigger id='exception-kind' className='w-full'>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value='block'>Blackout</SelectItem>
								<SelectItem value='open'>Extra opening</SelectItem>
							</SelectContent>
						</Select>
					)}
				/>
				<p className='text-muted-foreground text-sm'>
					{kind === 'open'
						? 'Open these dates and times in addition to weekly hours, including normally closed days. Blackouts still apply.'
						: 'Close these dates and times, even during an extra opening.'}
				</p>
			</div>
			<div
				className={`grid gap-4 ${scopeKind === 'site_resource_type' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
			>
				<div className='min-w-0 space-y-1'>
					<Label htmlFor='blackout-scope-kind'>Applies to</Label>
					<Controller
						control={control}
						name='scopeKind'
						render={({ field }) => (
							<Select
								onValueChange={(next) => {
									if (next !== 'site' && next !== 'site_resource_type' && next !== 'resource')
										return;
									field.onChange(next);
									if (next === 'site' || next === 'site_resource_type') {
										const firstSiteId = siteOptions[0]?.value ?? '';
										setValue('siteId', firstSiteId, {
											shouldDirty: true,
											shouldValidate: true,
										});
										if (next === 'site_resource_type') {
											setValue('resourceTypeId', resourceTypeOptions[0]?.value ?? '', {
												shouldDirty: true,
												shouldValidate: true,
											});
										}
									}
									if (next === 'resource') {
										setValue('resourceId', resourceOptions[0]?.value ?? '', {
											shouldDirty: true,
											shouldValidate: true,
										});
									}
								}}
								value={field.value}
							>
								<SelectTrigger className='w-full' id='blackout-scope-kind'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value='site'>Site</SelectItem>
									<SelectItem value='site_resource_type'>Resource type at a site</SelectItem>
									<SelectItem value='resource'>Specific resource</SelectItem>
								</SelectContent>
							</Select>
						)}
					/>
				</div>
				{(scopeKind === 'site' || scopeKind === 'site_resource_type') && (
					<div className='min-w-0 space-y-1'>
						<Label htmlFor='blackout-site'>Site</Label>
						<Controller
							control={control}
							name='siteId'
							render={({ field }) => (
								<Select onValueChange={field.onChange} value={field.value}>
									<SelectTrigger className='w-full' id='blackout-site'>
										<SelectValue placeholder='Select a site' />
									</SelectTrigger>
									<SelectContent>
										{siteOptions.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						/>
						{errors.siteId && <p className='text-destructive text-sm'>{errors.siteId.message}</p>}
					</div>
				)}
				{scopeKind === 'site_resource_type' && (
					<div className='min-w-0 space-y-1'>
						<Label htmlFor='blackout-resource-type'>Resource type</Label>
						<Controller
							control={control}
							name='resourceTypeId'
							render={({ field }) => (
								<Select onValueChange={field.onChange} value={field.value}>
									<SelectTrigger className='w-full' id='blackout-resource-type'>
										<SelectValue placeholder='Select a resource type' />
									</SelectTrigger>
									<SelectContent>
										{resourceTypeOptions.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						/>
						{errors.resourceTypeId && (
							<p className='text-destructive text-sm'>{errors.resourceTypeId.message}</p>
						)}
					</div>
				)}
				{scopeKind === 'resource' && (
					<div className='min-w-0 space-y-1'>
						<Label htmlFor='blackout-resource'>Resource</Label>
						<Controller
							control={control}
							name='resourceId'
							render={({ field }) => (
								<Select onValueChange={field.onChange} value={field.value}>
									<SelectTrigger className='w-full' id='blackout-resource'>
										<SelectValue placeholder='Select a resource' />
									</SelectTrigger>
									<SelectContent>
										{resourceOptions.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
						/>
						{errors.resourceId && (
							<p className='text-destructive text-sm'>{errors.resourceId.message}</p>
						)}
					</div>
				)}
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
				<Input
					id='blackout-note'
					placeholder={kind === 'open' ? 'e.g. Special weekend opening' : 'e.g. HVAC replacement'}
					{...register('note')}
				/>
			</div>

			{submitError && <p className='text-destructive text-sm'>{submitError}</p>}

			<div>
				<Button disabled={isSubmitting} type='submit'>
					<Icon isLoading={isSubmitting} name='Plus' />
					{isSubmitting ? 'Saving…' : kind === 'open' ? 'Add extra opening' : 'Add blackout'}
				</Button>
			</div>
		</form>
	);
}

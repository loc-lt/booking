import {
	type CreateSiteRequest,
	type Site,
	schemas,
	type UpdateSiteRequest,
} from '@booking-core/api-client';
import { Button, Icon, Input, Label } from '@booking-core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { Controller, type UseFormRegisterReturn, useForm } from 'react-hook-form';
import { TimezoneSelect } from './timezone-select';

function FieldError({ message }: { message?: string }) {
	return message ? <p className='text-destructive text-sm'>{message}</p> : null;
}

export function CreateSiteForm({
	onSubmit,
	isSubmitting,
	submitError,
}: {
	onSubmit: (value: CreateSiteRequest) => void;
	isSubmitting: boolean;
	submitError?: string;
}) {
	const {
		control,
		register,
		handleSubmit,
		formState: { errors },
	} = useForm<CreateSiteRequest>({
		resolver: zodResolver(schemas.createSiteBody),
		defaultValues: {
			code: '',
			name: '',
			timezone: 'Asia/Ho_Chi_Minh',
			address: { line1: '', city: '', region: '', postalCode: '', countryCode: 'VN' },
		},
	});

	return (
		<form className='flex flex-col gap-4' onSubmit={handleSubmit(onSubmit)}>
			<div className='grid gap-4 sm:grid-cols-2'>
				<div className='space-y-1'>
					<Label htmlFor='site-name'>Name</Label>
					<Input id='site-name' placeholder='Chi nhánh Hà Nội' {...register('name')} />
					<FieldError message={errors.name?.message} />
				</div>
				<div className='space-y-1'>
					<Label htmlFor='site-code'>Code</Label>
					<Input id='site-code' placeholder='hn' {...register('code')} />
					<FieldError message={errors.code?.message} />
				</div>
			</div>
			<div className='space-y-1'>
				<Label htmlFor='site-timezone'>IANA timezone</Label>
				<Controller
					control={control}
					name='timezone'
					render={({ field }) => (
						<TimezoneSelect id='site-timezone' onValueChange={field.onChange} value={field.value} />
					)}
				/>
				<p className='text-muted-foreground text-xs'>
					Timezones come from the browser's supported IANA timezone database.
				</p>
				<FieldError message={errors.timezone?.message} />
			</div>
			<AddressFields
				idPrefix='create-site'
				register={(name) => register(name)}
				errors={errors.address}
			/>
			{submitError && <p className='text-destructive text-sm'>{submitError}</p>}
			<div>
				<Button disabled={isSubmitting} type='submit'>
					<Icon isLoading={isSubmitting} name='Plus' />
					{isSubmitting ? 'Creating…' : 'Create site'}
				</Button>
			</div>
		</form>
	);
}

export function EditSiteForm({
	site,
	onSubmit,
	isSubmitting,
	submitError,
}: {
	site: Site;
	onSubmit: (value: UpdateSiteRequest) => void;
	isSubmitting: boolean;
	submitError?: string;
}) {
	const {
		register,
		handleSubmit,
		reset,
		formState: { errors, isDirty },
	} = useForm<UpdateSiteRequest>({
		resolver: zodResolver(schemas.updateSiteBody),
		defaultValues: { name: site.name, address: site.address },
	});

	useEffect(() => {
		reset({ name: site.name, address: site.address });
	}, [reset, site]);

	return (
		<form className='flex flex-col gap-4' onSubmit={handleSubmit(onSubmit)}>
			<div className='space-y-1'>
				<Label htmlFor={`site-name-${site.id}`}>Name</Label>
				<Input id={`site-name-${site.id}`} {...register('name')} />
				<FieldError message={errors.name?.message} />
			</div>
			<div className='space-y-1'>
				<Label htmlFor={`site-timezone-${site.id}`}>IANA timezone</Label>
				<Input id={`site-timezone-${site.id}`} readOnly value={site.timezone} />
				<p className='text-muted-foreground text-xs'>
					Fixed after creation so existing schedules and bookings keep their local time.
				</p>
			</div>
			<AddressFields
				idPrefix={`edit-site-${site.id}`}
				register={(name) => register(name)}
				errors={errors.address}
			/>
			{submitError && <p className='text-destructive text-sm'>{submitError}</p>}
			<div>
				<Button disabled={isSubmitting || !isDirty} type='submit'>
					<Icon isLoading={isSubmitting} name='Save' />
					{isSubmitting ? 'Saving…' : 'Save details'}
				</Button>
			</div>
		</form>
	);
}

function AddressFields({
	idPrefix,
	register,
	errors,
}: {
	idPrefix: string;
	register: (name: AddressFieldName) => UseFormRegisterReturn;
	errors?: {
		line1?: { message?: string };
		city?: { message?: string };
		region?: { message?: string };
		postalCode?: { message?: string };
		countryCode?: { message?: string };
	};
}) {
	return (
		<fieldset className='grid gap-4 rounded-lg border p-4 sm:grid-cols-2'>
			<legend className='px-1 text-sm font-medium'>Address</legend>
			<div className='space-y-1 sm:col-span-2'>
				<Label htmlFor={`${idPrefix}-line1`}>Street</Label>
				<Input id={`${idPrefix}-line1`} {...register('address.line1')} />
				<FieldError message={errors?.line1?.message} />
			</div>
			<div className='space-y-1'>
				<Label htmlFor={`${idPrefix}-city`}>City</Label>
				<Input id={`${idPrefix}-city`} {...register('address.city')} />
				<FieldError message={errors?.city?.message} />
			</div>
			<div className='space-y-1'>
				<Label htmlFor={`${idPrefix}-region`}>Region</Label>
				<Input id={`${idPrefix}-region`} {...register('address.region')} />
				<FieldError message={errors?.region?.message} />
			</div>
			<div className='space-y-1'>
				<Label htmlFor={`${idPrefix}-postal-code`}>Postal code</Label>
				<Input id={`${idPrefix}-postal-code`} {...register('address.postalCode')} />
				<FieldError message={errors?.postalCode?.message} />
			</div>
			<div className='space-y-1'>
				<Label htmlFor={`${idPrefix}-country-code`}>Country code</Label>
				<Input id={`${idPrefix}-country-code`} maxLength={2} {...register('address.countryCode')} />
				<FieldError message={errors?.countryCode?.message} />
			</div>
		</fieldset>
	);
}

type AddressFieldName =
	| 'address.line1'
	| 'address.city'
	| 'address.region'
	| 'address.postalCode'
	| 'address.countryCode';

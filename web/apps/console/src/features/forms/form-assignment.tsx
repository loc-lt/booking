import {
	getListBookingFormsQueryOptions,
	type Resource,
	type ResourceType,
	useAllPages,
	useUpdateResource,
	useUpdateResourceType,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Button,
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ManagementLink } from '../../components/management-link';
export function assignmentData(value: string) {
	return value === 'inherit' || value === 'none'
		? ({ bookingFormMode: value, bookingFormId: null } as const)
		: { bookingFormMode: 'form' as const, bookingFormId: value };
}
export function FormAssignmentSelect({
	value,
	onChange,
	allowInherit = true,
	disabled = false,
}: {
	value: string;
	onChange: (value: string) => void;
	allowInherit?: boolean;
	disabled?: boolean;
}) {
	const forms = useAllPages((cursor) => getListBookingFormsQueryOptions({ limit: 100, cursor }));
	const options = [
		...(allowInherit ? [{ value: 'inherit', label: 'Use resource-type default' }] : []),
		{ value: 'none', label: 'No form' },
		...forms.items
			.filter((f) => f.publishedVersion !== null)
			.map((f) => ({ value: f.id, label: f.name })),
	];
	return (
		<div className='space-y-2'>
			<Label>Booking form</Label>
			<Select
				items={options}
				value={value}
				onValueChange={(v) => {
					if (v) onChange(v);
				}}
				disabled={disabled || !forms.isComplete || !!forms.errorCode}
			>
				<SelectTrigger className='w-full' aria-label='Booking form'>
					<SelectValue placeholder='Choose a form' />
				</SelectTrigger>
				<SelectContent>
					{options.map((o) => (
						<SelectItem key={o.value} value={o.value}>
							{o.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{forms.isPending && <p className='text-sm'>Loading forms…</p>}
			{(forms.errorCode || (!forms.isPending && !forms.isComplete)) && (
				<p role='alert' className='text-sm'>
					Could not load forms. Refresh to retry.
				</p>
			)}
			<p className='text-muted-foreground text-xs'>Only published forms can be assigned.</p>
		</div>
	);
}
export function FormAssignmentCard({
	resource,
	resourceType,
}: {
	resource?: Resource;
	resourceType: ResourceType;
}) {
	const client = useQueryClient();
	const update = useUpdateResource();
	const updateType = useUpdateResourceType();
	const current = resource
		? resource.bookingFormMode === 'form'
			? (resource.bookingFormId ?? 'none')
			: (resource.bookingFormMode ?? 'inherit')
		: (resourceType.bookingFormId ?? 'none');
	const [selected, setSelected] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const value = selected ?? current;
	async function save() {
		setBusy(true);
		setError('');
		try {
			if (resource)
				await update.mutateAsync({ resourceId: resource.id, data: assignmentData(value) });
			else
				await updateType.mutateAsync({
					resourceTypeId: resourceType.id,
					data: {
						bookingFormId: value === 'none' ? null : value,
						baseVersion: resourceType.version,
						baseUpdatedAt: resourceType.updatedAt,
					},
				});
			trackEvent('booking_form_assigned', {
				scope: resource ? 'resource' : 'resource_type',
				formId: value,
			});
			await client.invalidateQueries();
			setSelected(null);
		} catch {
			setError('Could not save this assignment. Refresh the page and try again.');
		} finally {
			setBusy(false);
		}
	}
	return (
		<Card>
			<CardHeader>
				<CardTitle>Booking form</CardTitle>
				<CardAction>
					<ManagementLink to='/forms' />
				</CardAction>
			</CardHeader>
			<CardContent className='space-y-3'>
				<p className='text-muted-foreground text-sm'>
					{resource
						? 'Choose the questions people answer when booking this resource.'
						: 'Default questions for resources of this type at every site. Individual resources can override this.'}
				</p>
				<FormAssignmentSelect
					value={value}
					onChange={setSelected}
					allowInherit={!!resource}
					disabled={busy}
				/>
				{error && (
					<p role='alert' className='text-destructive text-sm'>
						{error}
					</p>
				)}
				<Button variant='outline' disabled={busy || value === current} onClick={() => void save()}>
					{busy ? 'Saving…' : 'Save assignment'}
				</Button>
			</CardContent>
		</Card>
	);
}

import {
	type Extra,
	type ExtraInput,
	getListExtrasQueryKey,
	getListResourcesQueryKey,
	type Resource,
	useCreateExtra,
	useUpdateExtra,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Button,
	Checkbox,
	Icon,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

export const SERVICE_KIND_OPTIONS = [
	{ value: 'service', label: 'Service request' },
	{ value: 'item', label: 'Item' },
	{ value: 'resource', label: 'Equipment reservation' },
];

export function ServiceForm({
	siteId,
	initial,
	resources,
	onSaved,
}: {
	siteId: string;
	initial?: Extra;
	resources: readonly Resource[];
	onSaved: () => void;
}) {
	const queryClient = useQueryClient();
	const create = useCreateExtra();
	const update = useUpdateExtra();
	const [draft, setDraft] = useState<ExtraInput>(
		initial ?? {
			siteId,
			name: '',
			kind: 'service',
			unitPriceMinor: 0,
			maxQuantity: 1,
			active: true,
		},
	);
	const [message, setMessage] = useState('');
	const equipmentOptions = resources
		.filter((item) => item.siteId === siteId && item.status === 'active')
		.map((item) => ({ value: item.id, label: item.label }));
	const busy = create.isPending || update.isPending;
	const save = () => {
		setMessage('');
		const options = {
			onSuccess: async (service: Extra) => {
				trackEvent(initial ? 'service_updated' : 'service_created', {
					serviceId: service.id,
					siteId,
					kind: service.kind,
				});
				await Promise.all([
					queryClient.invalidateQueries({ queryKey: getListExtrasQueryKey() }),
					queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
				]);
				onSaved();
			},
			onError: () =>
				setMessage('Could not save this service. Check the name, price, quantity and equipment.'),
		};
		if (initial) update.mutate({ extraId: initial.id, data: draft }, options);
		else create.mutate({ data: draft }, options);
	};
	return (
		<div className='space-y-3'>
			{initial && (
				<p className='text-muted-foreground text-sm'>
					Changes apply to every resource offering this service. Existing bookings keep their
					original details and prices.
				</p>
			)}
			<Label htmlFor='extra-name'>Name</Label>
			<Input
				id='extra-name'
				value={draft.name}
				onChange={(e) => setDraft({ ...draft, name: e.target.value })}
				placeholder='Cleaning, snacks, projector…'
			/>
			<Label htmlFor='extra-kind'>Type</Label>
			<Select
				items={SERVICE_KIND_OPTIONS}
				value={draft.kind}
				onValueChange={(kind) => {
					if (kind)
						setDraft({
							...draft,
							kind: kind as ExtraInput['kind'],
							resourceId: null,
							maxQuantity: 1,
						});
				}}
			>
				<SelectTrigger id='extra-kind' className='w-full'>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{SERVICE_KIND_OPTIONS.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<p className='text-muted-foreground text-sm'>
				{draft.kind === 'service'
					? 'A request such as cleaning. Staff and service times are not scheduled automatically.'
					: draft.kind === 'item'
						? 'A quantity such as snack boxes. Stock is not tracked automatically.'
						: 'Reserves one specific resource for the booking period and prevents overlapping reservations.'}
			</p>
			{draft.kind === 'resource' && (
				<>
					<Label htmlFor='extra-equipment'>Equipment</Label>
					<Select
						items={equipmentOptions}
						value={draft.resourceId ?? null}
						onValueChange={(resourceId) => setDraft({ ...draft, resourceId })}
					>
						<SelectTrigger id='extra-equipment' className='w-full'>
							<SelectValue placeholder='Choose equipment' />
						</SelectTrigger>
						<SelectContent>
							{equipmentOptions.map((option) => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</>
			)}
			<Label htmlFor='extra-price'>Unit price (minor units)</Label>
			<Input
				id='extra-price'
				type='number'
				min={0}
				max={1e12}
				step={1}
				value={draft.unitPriceMinor}
				onChange={(e) => setDraft({ ...draft, unitPriceMinor: Number(e.target.value) })}
			/>
			<Label htmlFor='extra-quantity'>Maximum quantity per booking</Label>
			<Input
				id='extra-quantity'
				type='number'
				min={1}
				max={1000}
				step={1}
				disabled={draft.kind === 'resource'}
				value={draft.maxQuantity}
				onChange={(e) => setDraft({ ...draft, maxQuantity: Number(e.target.value) })}
			/>
			<p className='text-muted-foreground text-sm'>
				{draft.kind === 'resource'
					? 'Always 1 because this service reserves one specific resource.'
					: 'The most units a member can add to a single booking. This is not a stock limit.'}
			</p>
			<div className='flex items-center gap-2'>
				<Checkbox
					id='extra-active'
					checked={draft.active}
					onCheckedChange={(checked) => setDraft({ ...draft, active: Boolean(checked) })}
				/>
				<Label htmlFor='extra-active'>Active</Label>
			</div>
			<p className='text-muted-foreground text-sm'>
				When inactive, this service cannot be added to new bookings. Existing bookings keep their
				services and prices.
			</p>
			<Button
				type='button'
				disabled={
					busy ||
					!draft.name.trim() ||
					!Number.isInteger(draft.unitPriceMinor) ||
					draft.unitPriceMinor < 0 ||
					draft.unitPriceMinor > 1e12 ||
					!Number.isInteger(draft.maxQuantity) ||
					draft.maxQuantity < 1 ||
					draft.maxQuantity > 1000 ||
					(draft.kind === 'resource' && !draft.resourceId)
				}
				onClick={save}
			>
				<Icon name='Check' />
				Save service
			</Button>
			{message && (
				<p role='alert' className='text-destructive text-sm'>
					{message}
				</p>
			)}
		</div>
	);
}

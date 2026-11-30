import {
	ApiError,
	type Extra,
	getGetResourceQueryKey,
	getGetResourceTypeServicesQueryKey,
	getListExtrasQueryOptions,
	getListResourcesQueryKey,
	type Resource,
	useAllPages,
	useGetResourceTypeServices,
	useSetResourceTypeServices,
	useUpdateResource,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { formatBookingMoney } from '@booking-core/booking-ui';
import {
	Button,
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
	Checkbox,
	Label,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ManagementLink } from '@/components/management-link';

function ServiceChoices({
	siteId,
	resource,
	selected,
	busy,
	onToggle,
}: {
	siteId: string;
	resource?: Resource;
	selected: string[];
	busy: boolean;
	onToggle: (service: Extra, checked: boolean) => void;
}) {
	const catalog = useAllPages((cursor) => getListExtrasQueryOptions({ limit: 100, cursor }));
	const services = catalog.items.filter(
		(service) => service.siteId === siteId && (!resource || service.resourceId !== resource.id),
	);
	if (catalog.isPending) return <p>Loading services…</p>;
	if (catalog.errorCode || !catalog.isComplete)
		return <p role='alert'>Could not load the services catalog.</p>;
	if (!services.length)
		return (
			<p className='text-muted-foreground text-sm'>
				No services at this site. Create them on the Services page.
			</p>
		);
	return (
		<div className='space-y-3'>
			{services.map((service) => {
				const inherited = resource?.inheritedExtraIds?.includes(service.id);
				const excluded = resource?.excludedExtraIds?.includes(service.id);
				const added = resource?.additionalExtraIds?.includes(service.id);
				return (
					<div key={service.id} className='flex items-center gap-2'>
						<Checkbox
							id={`service-${resource?.id ?? 'type'}-${service.id}`}
							checked={selected.includes(service.id)}
							disabled={busy}
							onCheckedChange={(checked) => onToggle(service, Boolean(checked))}
						/>
						<Label htmlFor={`service-${resource?.id ?? 'type'}-${service.id}`} className='flex-1'>
							{service.name} · {formatBookingMoney(service.unitPriceMinor, service.currency)}
							{excluded
								? ' · Excluded'
								: added
									? ' · Added for this resource'
									: inherited
										? ' · Inherited'
										: ''}
							{!service.active ? ' · Inactive' : ''}
						</Label>
					</div>
				);
			})}
		</div>
	);
}

function ServicesHeader({ title }: { title: string }) {
	return (
		<CardHeader className='flex flex-wrap items-center justify-between gap-3'>
			<CardTitle>{title}</CardTitle>
			<CardAction>
				<ManagementLink to='/services' />
			</CardAction>
		</CardHeader>
	);
}

export function ResourceTypeServicesCard({
	resourceTypeId,
	siteId,
}: {
	resourceTypeId: string;
	siteId: string;
}) {
	const queryClient = useQueryClient();
	const defaults = useGetResourceTypeServices(resourceTypeId, siteId);
	const save = useSetResourceTypeServices();
	const [message, setMessage] = useState('');
	const refresh = async () => {
		await Promise.all([
			queryClient.invalidateQueries({
				queryKey: getGetResourceTypeServicesQueryKey(resourceTypeId, siteId),
			}),
			queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
			queryClient.invalidateQueries({
				predicate: (query) =>
					typeof query.queryKey[0] === 'string' && /^\/resources\//.test(query.queryKey[0]),
			}),
		]);
	};
	const toggle = (service: Extra, checked: boolean) => {
		if (!defaults.data) return;
		setMessage('');
		const ids = defaults.data.extraIds.filter((id) => id !== service.id);
		save.mutate(
			{
				resourceTypeId,
				siteId,
				data: {
					extraIds: checked ? [...ids, service.id] : ids,
					baseVersion: defaults.data.version,
				},
			},
			{
				onSuccess: async () => {
					trackEvent('resource_type_services_updated', { resourceTypeId, siteId });
					await refresh();
				},
				onError: async (error) => {
					setMessage(
						error instanceof ApiError && error.code === 'STALE_VERSION'
							? 'Someone else changed these defaults. The latest selection has been reloaded; try again.'
							: 'Could not save service defaults. Try again.',
					);
					await refresh();
				},
			},
		);
	};
	return (
		<Card>
			<ServicesHeader title='Default services' />
			<CardContent className='space-y-3'>
				<p className='text-muted-foreground text-sm'>
					Available to all existing and future resources of this type at this site. Each resource
					can add or exclude services. Changes affect new bookings only.
				</p>
				{defaults.isPending ? (
					<p>Loading defaults…</p>
				) : defaults.isError ? (
					<p role='alert'>Could not load service defaults.</p>
				) : (
					<ServiceChoices
						siteId={siteId}
						selected={defaults.data.extraIds}
						busy={save.isPending}
						onToggle={toggle}
					/>
				)}
				{message && (
					<p role='alert' className='text-destructive text-sm'>
						{message}
					</p>
				)}
			</CardContent>
		</Card>
	);
}

export function ResourceExtrasCard({ resource }: { resource: Resource }) {
	const queryClient = useQueryClient();
	const assign = useUpdateResource();
	const [message, setMessage] = useState('');
	const save = (extraIds: string[], excludedExtraIds: string[]) => {
		setMessage('');
		assign.mutate(
			{ resourceId: resource.id, data: { extraIds, excludedExtraIds } },
			{
				onSuccess: async () => {
					trackEvent('resource_services_updated', {
						resourceId: resource.id,
						siteId: resource.siteId,
					});
					await Promise.all([
						queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
						queryClient.invalidateQueries({ queryKey: getGetResourceQueryKey(resource.id) }),
					]);
				},
				onError: () => setMessage('Could not save the selected services. Try again.'),
			},
		);
	};
	const toggle = (service: Extra, checked: boolean) => {
		const inherited = resource.inheritedExtraIds?.includes(service.id);
		const added = (resource.additionalExtraIds ?? []).filter((id) => id !== service.id);
		const excluded = (resource.excludedExtraIds ?? []).filter((id) => id !== service.id);
		save(
			checked && !inherited ? [...added, service.id] : added,
			!checked && inherited ? [...excluded, service.id] : excluded,
		);
	};
	const hasOverrides = Boolean(
		resource.additionalExtraIds?.length || resource.excludedExtraIds?.length,
	);
	return (
		<Card>
			<ServicesHeader title='Services' />
			<CardContent className='space-y-3'>
				<p className='text-muted-foreground text-sm'>
					Services are inherited from this resource type at this site. Select additional services or
					uncheck inherited ones to exclude them here. Inactive services stay configured but cannot
					be added to new bookings.
				</p>
				<ServiceChoices
					siteId={resource.siteId}
					resource={resource}
					selected={resource.extraIds ?? []}
					busy={assign.isPending}
					onToggle={toggle}
				/>
				{hasOverrides && (
					<Button variant='outline' disabled={assign.isPending} onClick={() => save([], [])}>
						Reset to type defaults
					</Button>
				)}
				{message && (
					<p role='alert' className='text-destructive text-sm'>
						{message}
					</p>
				)}
			</CardContent>
		</Card>
	);
}

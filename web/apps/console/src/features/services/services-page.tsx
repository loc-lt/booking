import {
	type Extra,
	getListExtrasQueryKey,
	getListExtrasQueryOptions,
	getListResourcesQueryOptions,
	getListResourceTypesQueryOptions,
	getListSitesQueryOptions,
	useAllPages,
	useUpdateExtra,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { formatBookingMoney } from '@booking-core/booking-ui';
import {
	Badge,
	Button,
	Card,
	CardContent,
	Icon,
	Label,
	Search,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { EditorAction } from '../../components/editor-action';
import { SERVICE_KIND_OPTIONS, ServiceForm } from './service-form';

export function ServicesPage() {
	const queryClient = useQueryClient();
	const catalog = useAllPages((cursor) => getListExtrasQueryOptions({ limit: 100, cursor }));
	const sites = useAllPages((cursor) => getListSitesQueryOptions({ limit: 100, cursor }));
	const resources = useAllPages((cursor) => getListResourcesQueryOptions({ limit: 100, cursor }));
	const types = useAllPages((cursor) => getListResourceTypesQueryOptions({ limit: 100, cursor }));
	const update = useUpdateExtra();
	const [selectedSite, setSelectedSite] = useState<string>();
	const [search, setSearch] = useState('');
	const [editor, setEditor] = useState<{ service?: Extra } | null>(null);
	const [message, setMessage] = useState('');
	const siteId = selectedSite ?? sites.items[0]?.id;
	const site = sites.items.find((item) => item.id === siteId);
	const siteOptions = sites.items.map((item) => ({ value: item.id, label: item.name }));
	const filtered = catalog.items.filter(
		(service) =>
			service.siteId === siteId && service.name.toLowerCase().includes(search.toLowerCase()),
	);
	const pending = catalog.isPending || sites.isPending || resources.isPending || types.isPending;
	const failed = [catalog, sites, resources, types].some(
		(feed) => feed.errorCode || (!feed.isPending && !feed.isComplete),
	);
	const equipment = resources.items.filter((resource) => {
		const mode = types.items.find((type) => type.id === resource.resourceTypeId)?.bookingMode;
		return mode === undefined || mode === 'exclusive';
	});
	useEffect(() => {
		trackEvent('services_viewed');
	}, []);
	const toggleActive = (service: Extra) => {
		setMessage('');
		update.mutate(
			{ extraId: service.id, data: { ...service, active: !service.active } },
			{
				onSuccess: async () => {
					trackEvent('service_updated', {
						serviceId: service.id,
						siteId: service.siteId,
						kind: service.kind,
					});
					await queryClient.invalidateQueries({ queryKey: getListExtrasQueryKey() });
				},
				onError: () => setMessage('Could not change service availability. Try again.'),
			},
		);
	};
	return (
		<div className='mx-auto flex max-w-6xl flex-col gap-6'>
			<div className='flex flex-wrap items-center justify-between gap-4'>
				<div>
					<h1 className='text-xl font-semibold'>Services</h1>
					<p className='text-muted-foreground text-sm'>
						Manage reusable services, items, and equipment. Offer them on any resource at the same
						site.
					</p>
				</div>
				<EditorAction
					action='add'
					subject='service'
					disabled={!siteId || pending || failed || site?.status !== 'active'}
					onClick={() => setEditor({})}
				/>
			</div>
			<div className='flex flex-wrap items-end gap-4'>
				<div className='flex w-64 flex-col gap-1'>
					<Label htmlFor='services-site'>Site</Label>
					<Select
						items={siteOptions}
						value={siteId ?? null}
						onValueChange={(value) => {
							if (value) {
								setSelectedSite(value);
								setEditor(null);
								setMessage('');
							}
						}}
					>
						<SelectTrigger id='services-site' className='w-full'>
							<SelectValue placeholder='Choose a site' />
						</SelectTrigger>
						<SelectContent>
							{siteOptions.map((option) => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<Search
					placeholder='Search services'
					value={search}
					onValueChange={setSearch}
					className='w-72'
				/>
			</div>
			{pending ? (
				<p>Loading services…</p>
			) : failed ? (
				<p role='alert' className='text-destructive'>
					Could not load the complete services catalog. Please try again.
				</p>
			) : !siteId ? (
				<p className='text-muted-foreground'>Create a site before adding services.</p>
			) : (
				<Card>
					<CardContent>
						{filtered.length === 0 ? (
							<p className='text-muted-foreground py-6'>
								{search
									? 'No services match your search.'
									: 'No services at this site yet. Add one, then select it on your resources.'}
							</p>
						) : (
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Name</TableHead>
										<TableHead>Type</TableHead>
										<TableHead>Unit price</TableHead>
										<TableHead>Max quantity</TableHead>
										<TableHead>Resources</TableHead>
										<TableHead>Status</TableHead>
										<TableHead>Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{filtered.map((service) => (
										<TableRow key={service.id}>
											<TableCell className='font-medium'>{service.name}</TableCell>
											<TableCell>
												{
													SERVICE_KIND_OPTIONS.find((option) => option.value === service.kind)
														?.label
												}
											</TableCell>
											<TableCell>
												{formatBookingMoney(service.unitPriceMinor, service.currency)}
											</TableCell>
											<TableCell>{service.maxQuantity}</TableCell>
											<TableCell>
												{
													resources.items.filter((resource) =>
														resource.extraIds?.includes(service.id),
													).length
												}
											</TableCell>
											<TableCell>
												<Badge variant={service.active ? 'secondary' : 'outline'}>
													{service.active ? 'Active' : 'Inactive'}
												</Badge>
											</TableCell>
											<TableCell>
												<div className='flex gap-2'>
													<EditorAction
														action='edit'
														subject='service'
														disabled={update.isPending}
														onClick={() => setEditor({ service })}
													/>
													<Button
														type='button'
														variant='ghost'
														disabled={update.isPending}
														onClick={() => toggleActive(service)}
													>
														<Icon name={service.active ? 'Ban' : 'Check'} />
														{service.active ? 'Deactivate' : 'Activate'}
													</Button>
												</div>
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}
					</CardContent>
				</Card>
			)}
			{message && (
				<p role='alert' className='text-destructive text-sm'>
					{message}
				</p>
			)}
			<Sheet
				open={editor !== null}
				onOpenChange={(open) => {
					if (!open) setEditor(null);
				}}
			>
				<SheetContent className='overflow-y-auto sm:max-w-lg'>
					<SheetHeader>
						<SheetTitle>{editor?.service ? 'Edit service' : 'Add service'}</SheetTitle>
						<SheetDescription>
							{site?.name} · Reusable across resources at this site.
						</SheetDescription>
					</SheetHeader>
					<div className='p-4'>
						{editor && siteId && (
							<ServiceForm
								key={editor.service?.id ?? `new-${siteId}`}
								siteId={siteId}
								initial={editor.service}
								resources={equipment}
								onSaved={() => setEditor(null)}
							/>
						)}
					</div>
				</SheetContent>
			</Sheet>
		</div>
	);
}

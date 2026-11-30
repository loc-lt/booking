import {
	ApiError,
	getGetSiteHoursQueryKey,
	getGetSiteQueryKey,
	getListSitesQueryKey,
	type Site,
	useCloseSite,
	useCreateSite,
	useGetSiteHours,
	useListSites,
	useReopenSite,
	useSetSiteHours,
	useUpdateSite,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Badge,
	Button,
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
	ConfirmationModal,
	Icon,
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	Skeleton,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { EditorAction } from '../../components/editor-action';
import { OpeningHoursEditor } from './opening-hours-editor';
import { CreateSiteForm, EditSiteForm } from './site-forms';

function errorLabel(error: unknown, action: string): string | undefined {
	if (!error) return undefined;
	if (error instanceof ApiError) {
		const detail =
			typeof error.body === 'object' && error.body && 'detail' in error.body
				? String(error.body.detail)
				: undefined;
		return detail ? `${action}: ${detail}` : `${action} (${error.code}).`;
	}
	return `${action} (UNKNOWN_ERROR).`;
}

export function SitesPage() {
	const queryClient = useQueryClient();
	const sitesQuery = useListSites({ limit: 100 });
	const createSite = useCreateSite();
	const [selectedId, setSelectedId] = useState<string>();
	const [creating, setCreating] = useState(false);
	const trackedView = useRef(false);
	const sites = sitesQuery.data?.data ?? [];

	useEffect(() => {
		if (sitesQuery.isPending || trackedView.current) return;
		trackedView.current = true;
		trackEvent('sites_viewed', { resultsCount: sites.length });
	}, [sites.length, sitesQuery.isPending]);

	useEffect(() => {
		if (!selectedId && sites[0]) setSelectedId(sites[0].id);
	}, [selectedId, sites]);

	function handleCreated(site: Site) {
		trackEvent('site_created', { siteId: site.id, timezone: site.timezone });
		queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
		setSelectedId(site.id);
		setCreating(false);
	}

	if (sitesQuery.error) {
		return (
			<div className='mx-auto max-w-4xl'>
				<p className='text-destructive text-sm'>
					{errorLabel(sitesQuery.error, "Couldn't load sites")}
				</p>
			</div>
		);
	}

	return (
		<div className='mx-auto flex max-w-6xl flex-col gap-6'>
			<div className='flex flex-wrap items-center justify-between gap-4'>
				<div>
					<h1 className='text-xl font-semibold'>Sites</h1>
					<p className='text-muted-foreground text-sm'>
						Manage site identity, address, timezone, and weekly opening hours.
					</p>
				</div>
				<EditorAction
					action='add'
					subject='site'
					onClick={() => {
						createSite.reset();
						setCreating(true);
					}}
				/>
			</div>

			{sitesQuery.isPending ? (
				<div className='grid gap-4 lg:grid-cols-[18rem_1fr]'>
					<Skeleton className='h-64' />
					<Skeleton className='h-[36rem]' />
				</div>
			) : sites.length === 0 ? (
				<Card>
					<CardHeader>
						<CardTitle>No sites yet</CardTitle>
						<CardDescription>Create a site before adding resources.</CardDescription>
					</CardHeader>
					<CardContent>
						<EditorAction
							action='add'
							subject='site'
							onClick={() => {
								createSite.reset();
								setCreating(true);
							}}
						/>
					</CardContent>
				</Card>
			) : (
				<div className='grid items-start gap-4 lg:grid-cols-[18rem_1fr]'>
					<Card>
						<CardHeader>
							<CardTitle>All sites</CardTitle>
						</CardHeader>
						<CardContent className='flex flex-col gap-2'>
							{sites.map((site) => (
								<button
									className={`rounded-lg border p-3 text-left transition-colors ${
										selectedId === site.id ? 'border-primary bg-muted' : 'hover:bg-muted/60'
									}`}
									key={site.id}
									onClick={() => setSelectedId(site.id)}
									type='button'
								>
									<span className='flex items-center justify-between gap-2 text-sm font-medium'>
										{site.name}
										{site.status === 'closed' && <Badge variant='destructive'>Closed</Badge>}
									</span>
									<span className='text-muted-foreground block text-xs'>
										{site.code} · {site.timezone}
									</span>
								</button>
							))}
						</CardContent>
					</Card>

					{sites.find((site) => site.id === selectedId) ? (
						<SitePanel site={sites.find((site) => site.id === selectedId) as Site} />
					) : null}
				</div>
			)}

			<Sheet
				onOpenChange={(open) => {
					setCreating(open);
					if (open) createSite.reset();
				}}
				open={creating}
			>
				<SheetContent className='data-[side=right]:sm:max-w-xl' side='right'>
					<SheetHeader>
						<SheetTitle>Create site</SheetTitle>
						<SheetDescription>
							New sites stay unavailable for bookings until you configure weekly opening hours.
						</SheetDescription>
					</SheetHeader>
					<div className='min-h-0 flex-1 overflow-y-auto px-4 pb-4'>
						<CreateSiteForm
							isSubmitting={createSite.isPending}
							onSubmit={(data) => createSite.mutate({ data }, { onSuccess: handleCreated })}
							submitError={errorLabel(createSite.error, "Couldn't create the site")}
						/>
					</div>
				</SheetContent>
			</Sheet>
		</div>
	);
}

function SitePanel({ site }: { site: Site }) {
	const queryClient = useQueryClient();
	const hoursQuery = useGetSiteHours(site.id);
	const updateSite = useUpdateSite();
	const setHours = useSetSiteHours();
	const closeSiteMutation = useCloseSite();
	const reopenSiteMutation = useReopenSite();
	const [closeConfirmationOpen, setCloseConfirmationOpen] = useState(false);

	function invalidateSite() {
		queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
		queryClient.invalidateQueries({ queryKey: getGetSiteQueryKey(site.id) });
	}

	return (
		<div className='flex min-w-0 flex-col gap-4'>
			<Card>
				<CardHeader>
					<div className='flex flex-wrap items-start justify-between gap-2'>
						<div>
							<CardTitle>{site.name}</CardTitle>
							<CardDescription>
								{site.code} · {site.timezone} ({site.currentOffset})
							</CardDescription>
						</div>
						<div className='flex items-center gap-2'>
							<Badge variant={site.status === 'closed' ? 'destructive' : 'outline'}>
								{site.status === 'closed' ? 'Closed' : 'Active'}
							</Badge>
							{site.status === 'closed' ? (
								<Button
									disabled={reopenSiteMutation.isPending}
									onClick={() =>
										reopenSiteMutation.mutate(
											{ siteId: site.id },
											{
												onSuccess: () => {
													trackEvent('site_reopened', { siteId: site.id });
													invalidateSite();
												},
											},
										)
									}
									size='sm'
									type='button'
									variant='outline'
								>
									<Icon isLoading={reopenSiteMutation.isPending} name='RotateCcw' />
									Reopen site
								</Button>
							) : (
								<Button
									onClick={() => {
										closeSiteMutation.reset();
										setCloseConfirmationOpen(true);
									}}
									size='sm'
									type='button'
									variant='outline'
								>
									<Icon name='CircleOff' /> Close site
								</Button>
							)}
						</div>
					</div>
				</CardHeader>
				<CardContent>
					{reopenSiteMutation.error && (
						<p className='text-destructive mb-4 text-sm'>
							{errorLabel(reopenSiteMutation.error, "Couldn't reopen the site")}
						</p>
					)}
					<EditSiteForm
						isSubmitting={updateSite.isPending}
						onSubmit={(data) =>
							updateSite.mutate(
								{ siteId: site.id, data },
								{
									onSuccess: () => {
										trackEvent('site_updated', { siteId: site.id });
										queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
										queryClient.invalidateQueries({ queryKey: getGetSiteQueryKey(site.id) });
									},
								},
							)
						}
						site={site}
						submitError={errorLabel(updateSite.error, "Couldn't update the site")}
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Weekly opening hours</CardTitle>
					<CardDescription>
						Resources inherit these hours unless they have their own override. Multiple ranges per
						day are allowed.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{hoursQuery.isPending ? (
						<Skeleton className='h-96' />
					) : hoursQuery.error || !hoursQuery.data ? (
						<p className='text-destructive text-sm'>
							{errorLabel(hoursQuery.error, "Couldn't load opening hours")}
						</p>
					) : (
						<OpeningHoursEditor
							error={errorLabel(setHours.error, "Couldn't save opening hours")}
							isSaving={setHours.isPending}
							onSave={(data) =>
								setHours.mutate(
									{ siteId: site.id, data },
									{
										onSuccess: () => {
											trackEvent('site_hours_updated', {
												siteId: site.id,
												rangeCount: data.weekly.length,
											});
											queryClient.invalidateQueries({
												queryKey: getGetSiteHoursQueryKey(site.id),
											});
										},
									},
								)
							}
							weekly={hoursQuery.data.weekly}
						/>
					)}
				</CardContent>
			</Card>

			<ConfirmationModal
				cancelLabel='Keep site active'
				confirmLabel='Close site'
				dangerous
				description={`Close ${site.name}? Its resources and booking history will be preserved. The site can only be closed when it has no upcoming or in-progress bookings.`}
				icon='CircleOff'
				isConfirming={closeSiteMutation.isPending}
				onConfirm={() =>
					closeSiteMutation.mutate(
						{ siteId: site.id },
						{
							onSuccess: () => {
								trackEvent('site_closed', { siteId: site.id });
								setCloseConfirmationOpen(false);
								invalidateSite();
							},
						},
					)
				}
				onOpenChange={setCloseConfirmationOpen}
				open={closeConfirmationOpen}
				title='Close this site?'
			>
				{closeSiteMutation.error && (
					<p className='text-destructive text-sm'>
						{errorLabel(closeSiteMutation.error, "Couldn't close the site")}
					</p>
				)}
			</ConfirmationModal>
		</div>
	);
}

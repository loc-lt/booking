import {
	ApiError,
	getGetResourceHoursQueryKey,
	type Resource,
	useDeleteResourceHours,
	useGetResourceHours,
	useSetResourceHours,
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
	Icon,
	Skeleton,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { OpeningHoursEditor } from '@/features/sites';

function errorLabel(error: unknown, action: string): string | undefined {
	if (!error) return undefined;
	return `${action} (${error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'}).`;
}

export function ResourceHoursCard({ resource }: { resource: Resource }) {
	const queryClient = useQueryClient();
	const hoursQuery = useGetResourceHours(resource.id);
	const setHours = useSetResourceHours();
	const deleteHours = useDeleteResourceHours();

	function invalidate() {
		queryClient.invalidateQueries({ queryKey: getGetResourceHoursQueryKey(resource.id) });
	}

	return (
		<Card>
			<CardHeader>
				<div className='flex flex-wrap items-start justify-between gap-2'>
					<div>
						<CardTitle>Weekly opening hours</CardTitle>
						<CardDescription>
							An override may extend beyond the site's hours. Remove it to inherit again.
						</CardDescription>
					</div>
					{hoursQuery.data && (
						<Badge variant={hoursQuery.data.inherited ? 'outline' : 'secondary'}>
							{hoursQuery.data.inherited ? 'Inherited from site' : 'Resource override'}
						</Badge>
					)}
				</div>
			</CardHeader>
			<CardContent className='flex flex-col gap-4'>
				{hoursQuery.isPending ? (
					<Skeleton className='h-96' />
				) : hoursQuery.error || !hoursQuery.data ? (
					<p className='text-destructive text-sm'>
						{errorLabel(hoursQuery.error, "Couldn't load opening hours")}
					</p>
				) : (
					<>
						<OpeningHoursEditor
							error={errorLabel(setHours.error, "Couldn't save opening hours")}
							isSaving={setHours.isPending}
							onSave={(data) =>
								setHours.mutate(
									{ resourceId: resource.id, data },
									{
										onSuccess: () => {
											trackEvent('resource_hours_updated', {
												resourceId: resource.id,
												rangeCount: data.weekly.length,
											});
											invalidate();
										},
									},
								)
							}
							weekly={hoursQuery.data.weekly}
						/>
						{!hoursQuery.data.inherited && (
							<div className='border-t pt-4'>
								<Button
									disabled={deleteHours.isPending}
									onClick={() =>
										deleteHours.mutate(
											{ resourceId: resource.id },
											{
												onSuccess: () => {
													trackEvent('resource_hours_inheritance_restored', {
														resourceId: resource.id,
													});
													invalidate();
												},
											},
										)
									}
									type='button'
									variant='outline'
								>
									<Icon isLoading={deleteHours.isPending} name='RotateCcw' />
									{deleteHours.isPending ? 'Restoring…' : 'Restore site hours'}
								</Button>
								{deleteHours.error && (
									<p className='text-destructive mt-2 text-sm'>
										{errorLabel(deleteHours.error, "Couldn't restore site hours")}
									</p>
								)}
							</div>
						)}
					</>
				)}
			</CardContent>
		</Card>
	);
}

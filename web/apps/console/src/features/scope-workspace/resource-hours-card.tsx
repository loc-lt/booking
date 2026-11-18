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
		<Card className='gap-0 py-0'>
			<details className='group/hours'>
				<summary className='focus-visible:ring-ring flex cursor-pointer list-none items-center gap-3 p-(--card-spacing) outline-none focus-visible:ring-2 focus-visible:ring-inset [&::-webkit-details-marker]:hidden'>
					<Icon
						className='text-muted-foreground shrink-0 transition-transform group-open/hours:rotate-90'
						name='ChevronRight'
					/>
					<span className='flex flex-1 flex-wrap items-center justify-between gap-2'>
						<span className='text-base leading-snug font-medium'>Weekly opening hours</span>
						{hoursQuery.data && (
							<Badge variant={hoursQuery.data.inherited ? 'outline' : 'secondary'}>
								{hoursQuery.data.inherited ? 'Inherited from site' : 'Resource override'}
							</Badge>
						)}
					</span>
				</summary>
				<CardContent className='flex flex-col gap-4 pb-(--card-spacing)'>
					<CardDescription>
						An override may extend beyond the site's hours. Remove it to inherit again.
					</CardDescription>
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
			</details>
		</Card>
	);
}

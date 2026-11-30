import {
	type ApiError,
	getGetResourceQueryKey,
	getListResourcesQueryKey,
	getSearchAvailabilityQueryKey,
	type Resource,
	useActivateResource,
	useDeactivateResource,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { Label, Switch } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';

export function ResourceBookingStatus({ resource }: { resource: Resource }) {
	const queryClient = useQueryClient();
	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
			queryClient.invalidateQueries({ queryKey: getGetResourceQueryKey(resource.id) }),
			queryClient.invalidateQueries({ queryKey: getSearchAvailabilityQueryKey() }),
		]);
	async function saved(next: boolean) {
		trackEvent('resource_booking_status_updated', {
			resourceId: resource.id,
			siteId: resource.siteId,
			active: next,
		});
		await refresh();
	}
	const activate = useActivateResource<ApiError>({
		mutation: {
			onSuccess: () => saved(true),
			onError: async () => {
				await refresh();
			},
		},
	});
	const deactivate = useDeactivateResource<ApiError>({
		mutation: {
			onSuccess: () => saved(false),
			onError: async () => {
				await refresh();
			},
		},
	});
	const busy = activate.isPending || deactivate.isPending;
	const error = activate.error ?? deactivate.error;
	const active = resource.status === 'active';
	const id = `resource-active-${resource.id}`;

	function changeActive(next: boolean) {
		if (busy || next === active) return;
		activate.reset();
		deactivate.reset();
		const mutation = next ? activate : deactivate;
		mutation.mutate({ resourceId: resource.id, data: {} });
	}

	return (
		<div className='rounded-xl border p-4' aria-busy={busy}>
			<div className='flex items-start justify-between gap-4'>
				<div className='space-y-1'>
					<Label htmlFor={id}>Active</Label>
					<p id={`${id}-description`} className='text-muted-foreground text-sm'>
						Allow new bookings. Turning this off keeps existing bookings unchanged.
					</p>
					<p className='text-muted-foreground text-sm' role='status'>
						{busy ? 'Saving…' : active ? 'Enabled for new bookings.' : 'Disabled for new bookings.'}
					</p>
				</div>
				<Switch
					id={id}
					checked={active}
					disabled={busy || resource.status === 'archived'}
					onCheckedChange={changeActive}
					aria-describedby={`${id}-description`}
				/>
			</div>
			{error && (
				<p role='alert' className='text-destructive mt-2 text-sm'>
					{error.code === 'FORBIDDEN'
						? 'You do not have permission to change this resource.'
						: error.code === 'INVALID_TRANSITION'
							? 'The resource status changed. Review its current status and try again.'
							: 'Could not update booking status. Please try again.'}
				</p>
			)}
		</div>
	);
}

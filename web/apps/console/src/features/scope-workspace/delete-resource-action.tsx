import {
	ApiError,
	getListResourcesQueryKey,
	getListResourceTypesQueryKey,
	getSearchAvailabilityQueryKey,
	useDeleteResource,
	useDeleteResourceType,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Icon,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

export function DeleteResourceAction({
	kind,
	id,
	name,
	onDeleted,
}: {
	kind: 'resource' | 'resource type';
	id: string;
	name: string;
	onDeleted: () => void;
}) {
	const [open, setOpen] = useState(false);
	const queryClient = useQueryClient();
	async function deleted() {
		trackEvent(kind === 'resource' ? 'resource_deleted' : 'resource_type_deleted', { id });
		setOpen(false);
		onDeleted();
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
			queryClient.invalidateQueries({ queryKey: getListResourceTypesQueryKey() }),
			queryClient.invalidateQueries({ queryKey: getSearchAvailabilityQueryKey() }),
		]);
	}
	const resource = useDeleteResource<ApiError>({ mutation: { onSuccess: deleted } });
	const type = useDeleteResourceType<ApiError>({ mutation: { onSuccess: deleted } });
	const mutation = kind === 'resource' ? resource : type;
	const error = mutation.error;
	const detail =
		error instanceof ApiError ? (error.body as { detail?: string })?.detail : undefined;
	return (
		<>
			<Button
				type='button'
				variant='outline'
				size='sm'
				className='text-destructive'
				onClick={() => {
					mutation.reset();
					setOpen(true);
				}}
			>
				<Icon name='Trash' />
				Delete {kind}
			</Button>
			<Dialog
				open={open}
				onOpenChange={(next) => {
					if (!mutation.isPending) setOpen(next);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Delete {kind}?</DialogTitle>
						<DialogDescription>
							Delete “{name}”? It will be removed from management and booking lists. Booking history
							is kept. This cannot be undone here.
						</DialogDescription>
					</DialogHeader>
					<p className='text-muted-foreground text-sm'>
						{kind === 'resource'
							? 'Settle upcoming or running bookings and reassign equipment services first. Descriptive references are not deleted.'
							: 'This deletes the type across all sites. Delete all resources of this type first.'}
					</p>
					{error && (
						<p role='alert' className='text-destructive text-sm'>
							{error.code === 'INVALID_TRANSITION' && detail
								? detail
								: error.code === 'FORBIDDEN'
									? 'You do not have permission to delete this item.'
									: error.code === 'NOT_FOUND'
										? 'This item no longer exists. Close this dialog and refresh the page.'
										: 'Could not delete this item. Please try again.'}
						</p>
					)}
					<DialogFooter>
						<Button
							type='button'
							variant='outline'
							disabled={mutation.isPending}
							onClick={() => setOpen(false)}
						>
							<Icon name='X' />
							Cancel
						</Button>
						<Button
							type='button'
							variant='destructive'
							disabled={mutation.isPending}
							onClick={() => {
								if (kind === 'resource') resource.mutate({ resourceId: id });
								else type.mutate({ resourceTypeId: id });
							}}
						>
							<Icon name='Trash' isLoading={mutation.isPending} />
							Delete {kind}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}

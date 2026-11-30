import type { AvailabilityException } from '@booking-core/api-client';
import { formatTimeRange } from '@booking-core/booking-ui';
import {
	Badge,
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
	Skeleton,
} from '@booking-core/ui';
import { ManagementLink } from '@/components/management-link';
import { blackoutScopeLabel } from './blackouts-for-node';
import type { Feed } from './use-all-pages';

export function BlackoutsCard({
	blackouts,
	feed,
	resourceLabel,
	resourceTypeLabel,
}: {
	blackouts: readonly AvailabilityException[];
	feed: Feed<AvailabilityException>;
	resourceLabel: (resourceId: string) => string | undefined;
	resourceTypeLabel: (resourceTypeId: string) => string | undefined;
}) {
	return (
		<Card>
			<CardHeader className='flex flex-wrap items-center justify-between gap-3'>
				<CardTitle>Upcoming blackouts</CardTitle>
				<CardAction>
					<ManagementLink to='/blackouts' />
				</CardAction>
			</CardHeader>
			<CardContent className='flex flex-col gap-2'>
				{feed.isPending ? (
					<Skeleton className='h-10 w-full' />
				) : feed.errorCode ? (
					<p className='text-destructive text-sm'>Couldn't load blackouts ({feed.errorCode}).</p>
				) : blackouts.length === 0 ? (
					<p className='text-muted-foreground text-sm'>No upcoming blackouts.</p>
				) : (
					blackouts.map((blackout) => (
						<div className='flex items-center gap-2 text-sm' key={blackout.id}>
							<Badge variant='outline'>{blackoutScopeLabel(blackout)}</Badge>
							{blackout.resourceId && resourceLabel(blackout.resourceId) && (
								<span className='font-medium'>{resourceLabel(blackout.resourceId)}</span>
							)}
							{blackout.resourceTypeId && resourceTypeLabel(blackout.resourceTypeId) && (
								<span className='font-medium'>{resourceTypeLabel(blackout.resourceTypeId)}</span>
							)}
							<span>{formatTimeRange(blackout.start, blackout.end)}</span>
							{blackout.note && (
								<span className='text-muted-foreground min-w-0 truncate'>{blackout.note}</span>
							)}
						</div>
					))
				)}
			</CardContent>
		</Card>
	);
}

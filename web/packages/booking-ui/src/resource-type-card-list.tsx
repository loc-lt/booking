import type { Resource, ResourceType } from '@booking-core/api-client';
import { Card, CardHeader, CardTitle } from '@booking-core/ui';
import { cn } from 'cn';
import type { ReactNode } from 'react';

export interface ResourceTypeCardListProps {
	resourceTypes: ResourceType[];
	/** All resources, used only to count how many belong to each type. */
	resources: Resource[];
	value?: string;
	onValueChange: (resourceTypeId: string) => void;
	disabled?: boolean;
	emptyState?: ReactNode;
	className?: string;
}

/** Selectable list of resource types, each showing its resource count — filters a `ResourceCardList` below it. */
export function ResourceTypeCardList({
	resourceTypes,
	resources,
	value,
	onValueChange,
	disabled,
	emptyState = 'No resource types yet.',
	className,
}: ResourceTypeCardListProps) {
	if (resourceTypes.length === 0) {
		return <p className='text-muted-foreground text-sm'>{emptyState}</p>;
	}

	return (
		<div className={cn('flex flex-col gap-2 p-1', className)} role='radiogroup'>
			{resourceTypes.map((resourceType) => {
				const count = resources.filter(
					(resource) => resource.resourceTypeId === resourceType.id,
				).length;
				const selected = resourceType.id === value;

				return (
					<Card
						aria-checked={selected}
						aria-disabled={disabled}
						className={cn(
							'cursor-pointer py-3 transition-colors',
							selected ? 'ring-primary ring-2' : 'hover:bg-accent',
							disabled && 'pointer-events-none opacity-50',
						)}
						key={resourceType.id}
						onClick={() => !disabled && onValueChange(resourceType.id)}
						onKeyDown={(event) => {
							if (disabled) return;
							if (event.key === 'Enter' || event.key === ' ') {
								event.preventDefault();
								onValueChange(resourceType.id);
							}
						}}
						role='radio'
						size='sm'
						tabIndex={disabled ? -1 : 0}
					>
						<CardHeader>
							<CardTitle className='flex items-center justify-between gap-2'>
								<span>{resourceType.label}</span>
								<span className='text-muted-foreground text-xs font-normal'>
									{count} {count === 1 ? 'resource' : 'resources'}
								</span>
							</CardTitle>
						</CardHeader>
					</Card>
				);
			})}
		</div>
	);
}

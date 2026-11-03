import type { FieldDefinition, Resource } from '@booking-core/api-client';
import { FieldValueView, type ReferenceOption } from '@booking-core/custom-fields';
import { Card, CardContent, CardHeader, CardTitle } from '@booking-core/ui';
import { cn } from 'cn';
import type { ReactNode } from 'react';

export interface ResourceCardListProps {
	resources: Resource[];
	/** The resource's own fields to show on each card — pass resource-scoped fields only (see `isResourceScoped`). */
	fields?: FieldDefinition[];
	referenceOptions?: Record<string, ReferenceOption[]>;
	value?: string;
	onValueChange: (resourceId: string) => void;
	disabled?: boolean;
	emptyState?: ReactNode;
	className?: string;
}

/** Selectable list of resources, each showing its custom field values — picking one is the equivalent of `ResourceSelect`'s value. */
export function ResourceCardList({
	resources,
	fields = [],
	referenceOptions,
	value,
	onValueChange,
	disabled,
	emptyState = 'No resources of this type yet.',
	className,
}: ResourceCardListProps) {
	if (resources.length === 0) {
		return <p className='text-muted-foreground text-sm'>{emptyState}</p>;
	}

	return (
		<div className={cn('flex flex-col gap-2 p-1', className)} role='radiogroup'>
			{resources.map((resource) => {
				const selected = resource.id === value;

				return (
					<Card
						aria-checked={selected}
						aria-disabled={disabled}
						className={cn(
							'cursor-pointer py-3 transition-colors',
							selected ? 'ring-primary ring-2' : 'hover:bg-accent',
							disabled && 'pointer-events-none opacity-50',
						)}
						key={resource.id}
						onClick={() => !disabled && onValueChange(resource.id)}
						onKeyDown={(event) => {
							if (disabled) return;
							if (event.key === 'Enter' || event.key === ' ') {
								event.preventDefault();
								onValueChange(resource.id);
							}
						}}
						role='radio'
						size='sm'
						tabIndex={disabled ? -1 : 0}
					>
						<CardHeader>
							<CardTitle>{resource.label}</CardTitle>
						</CardHeader>
						{fields.length > 0 ? (
							<CardContent className='flex flex-col gap-1'>
								{fields.map((field) => (
									<FieldValueView
										field={field}
										key={field.key}
										referenceOptions={referenceOptions}
										value={resource.customFieldValues[field.key]}
									/>
								))}
							</CardContent>
						) : null}
					</Card>
				);
			})}
		</div>
	);
}

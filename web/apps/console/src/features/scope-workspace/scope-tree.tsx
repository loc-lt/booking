import { Badge, Button, Icon } from '@booking-core/ui';
import { useEffect, useState } from 'react';
import {
	type ScopeIndex,
	type ScopeNodeRef,
	type ScopeTreeGroup,
	SITE_NODE,
	sameNodeRef,
} from './scope-model';

/**
 * Only an open group's rows are mounted — with hundreds of resources the DOM
 * holds one group's worth of buttons, not all of them.
 */
export function ScopeTree({
	groups,
	index,
	isSearching,
	selected,
	onSelect,
	onCreateResourceType,
}: {
	groups: readonly ScopeTreeGroup[];
	index: ScopeIndex;
	isSearching: boolean;
	selected: ScopeNodeRef;
	onSelect: (ref: ScopeNodeRef) => void;
	onCreateResourceType: () => void;
}) {
	const [openTypeIds, setOpenTypeIds] = useState<ReadonlySet<string>>(() => new Set());

	// A resource selected from elsewhere (the type pane's list, a search click)
	// opens its group so the highlighted row is actually visible.
	const selectedTypeId = selected.kind === 'resource' ? selected.resourceTypeId : undefined;
	useEffect(() => {
		if (!selectedTypeId) return;
		setOpenTypeIds((prev) => {
			if (prev.has(selectedTypeId)) return prev;
			return new Set(prev).add(selectedTypeId);
		});
	}, [selectedTypeId]);

	function toggle(typeId: string) {
		setOpenTypeIds((prev) => {
			const next = new Set(prev);
			if (next.has(typeId)) {
				next.delete(typeId);
			} else {
				next.add(typeId);
			}
			return next;
		});
	}

	return (
		<div className='flex flex-col gap-1'>
			<ScopeTreeNode
				isSelected={sameNodeRef(selected, SITE_NODE)}
				label={index.site.label}
				onSelect={() => onSelect(SITE_NODE)}
				sublabel={`Whole site · ${index.totalResourceCount} resources`}
			/>

			{groups.length === 0 && (
				<p className='text-muted-foreground px-3 py-2 text-sm'>
					{isSearching ? 'Nothing matches that search.' : 'No resource types yet.'}
				</p>
			)}

			{groups.map((group) => {
				const typeRef: ScopeNodeRef = { kind: 'type', resourceTypeId: group.resourceType.id };
				const isOpen = isSearching || openTypeIds.has(group.resourceType.id);
				const isSelected = sameNodeRef(selected, typeRef);
				return (
					<details key={group.resourceType.id} open={isOpen}>
						{/* preventDefault stops the native toggle: the label selects the
						    type and only the chevron toggles — different intents. */}
						<summary
							className={`flex cursor-pointer list-none items-center gap-1 rounded-md border px-2 py-2 text-left text-sm transition-colors [&::-webkit-details-marker]:hidden ${
								isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted border-transparent'
							}`}
							onClick={(event) => {
								event.preventDefault();
								onSelect(typeRef);
							}}
						>
							<button
								aria-expanded={isOpen}
								aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${group.resourceType.label}`}
								className='hover:bg-muted rounded p-0.5'
								onClick={(event) => {
									event.preventDefault();
									event.stopPropagation();
									toggle(group.resourceType.id);
								}}
								type='button'
							>
								<Icon
									className={`text-muted-foreground transition-transform ${isOpen ? 'rotate-90' : ''}`}
									name='ChevronRight'
								/>
							</button>
							<span className='min-w-0 flex-1 truncate font-medium'>
								{group.resourceType.label}
							</span>
							<Badge variant='secondary'>{group.totalCount}</Badge>
						</summary>

						{isOpen && (
							<div className='flex flex-col gap-0.5 pt-0.5'>
								{group.resources.length === 0 && (
									<p className='text-muted-foreground py-1 pl-9 text-sm'>No resources yet.</p>
								)}
								{group.resources.map((resource) => {
									const resourceRef: ScopeNodeRef = {
										kind: 'resource',
										resourceId: resource.id,
										resourceTypeId: group.resourceType.id,
									};
									return (
										<ScopeTreeNode
											indented
											isSelected={sameNodeRef(selected, resourceRef)}
											key={resource.id}
											label={resource.label}
											onSelect={() => onSelect(resourceRef)}
											statusBadge={resource.status === 'active' ? undefined : resource.status}
										/>
									);
								})}
							</div>
						)}
					</details>
				);
			})}

			<Button className='mt-2' onClick={onCreateResourceType} type='button' variant='outline'>
				<Icon name='Plus' />
				New resource type
			</Button>
		</div>
	);
}

function ScopeTreeNode({
	label,
	sublabel,
	statusBadge,
	isSelected,
	indented,
	onSelect,
}: {
	label: string;
	sublabel?: string;
	statusBadge?: string;
	isSelected: boolean;
	indented?: boolean;
	onSelect: () => void;
}) {
	return (
		<button
			className={`flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
				indented ? 'ml-6' : ''
			} ${isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted border-transparent'}`}
			onClick={onSelect}
			type='button'
		>
			<span className='min-w-0 flex-1'>
				<span className='block truncate font-medium'>{label}</span>
				{sublabel && (
					<span className='text-muted-foreground block truncate text-xs'>{sublabel}</span>
				)}
			</span>
			{statusBadge && <Badge variant='outline'>{statusBadge}</Badge>}
		</button>
	);
}

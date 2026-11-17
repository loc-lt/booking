import type { Resource, ResourceType } from '@booking-core/api-client';
import { Badge, Button, Card, CardContent, Icon, Search, Skeleton } from '@booking-core/ui';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

export interface ResourceTreeSidebarProps {
	resourceTypes: readonly ResourceType[];
	resourcesByTypeId: ReadonlyMap<string, readonly Resource[]>;
	selectedResourceTypeId?: string;
	selectedResourceId?: string;
	site?: { label: string; totalResourceCount: number; isSelected: boolean };
	onSelectSite?: () => void;
	/** When omitted, clicking a resource-type row toggles it instead of selecting it. */
	onSelectResourceType?: (resourceTypeId: string) => void;
	onSelectResource: (resourceTypeId: string, resourceId: string) => void;
	onCreateResourceType?: () => void;
	resourceTypeBadges?: ReadonlyMap<string, number>;
	resourceBadges?: ReadonlyMap<string, number>;
	badgeLabel?: (count: number) => string;
	isLoading?: boolean;
	errorMessage?: string;
	warningMessage?: string;
	className?: string;
	/** Optional context control rendered between the heading and search. */
	siteSelector?: ReactNode;
}

interface TreeGroup {
	resourceType: ResourceType;
	resources: readonly Resource[];
	totalResourceCount: number;
}

/**
 * Searchable resource hierarchy shared by resource-management and calendar screens.
 * Selection is controlled by the caller; expansion stays local because opening a
 * type is navigation within the tree, not a page-level data selection.
 */
export function ResourceTreeSidebar({
	resourceTypes,
	resourcesByTypeId,
	selectedResourceTypeId,
	selectedResourceId,
	site,
	onSelectSite,
	onSelectResourceType,
	onSelectResource,
	onCreateResourceType,
	resourceTypeBadges,
	resourceBadges,
	badgeLabel = resourceCountLabel,
	isLoading = false,
	errorMessage,
	warningMessage,
	className = '',
	siteSelector,
}: ResourceTreeSidebarProps) {
	const [query, setQuery] = useState('');
	const [openTypeIds, setOpenTypeIds] = useState<ReadonlySet<string>>(() => new Set());
	const groups = useMemo(
		() => filterGroups(resourceTypes, resourcesByTypeId, query),
		[resourceTypes, resourcesByTypeId, query],
	);

	// A resource selected by the page (including Calendar's initial closest-
	// booking selection) opens its group so the highlighted row is visible.
	useEffect(() => {
		if (!selectedResourceId) return;
		const selectedTypeId = resourceTypes.find((resourceType) =>
			(resourcesByTypeId.get(resourceType.id) ?? []).some(
				(resource) => resource.id === selectedResourceId,
			),
		)?.id;
		if (!selectedTypeId) return;
		setOpenTypeIds((previous) => {
			if (previous.has(selectedTypeId)) return previous;
			return new Set(previous).add(selectedTypeId);
		});
	}, [resourceTypes, resourcesByTypeId, selectedResourceId]);

	function toggle(typeId: string) {
		setOpenTypeIds((previous) => {
			const next = new Set(previous);
			if (next.has(typeId)) next.delete(typeId);
			else next.add(typeId);
			return next;
		});
	}

	return (
		<div className={`flex min-h-0 w-full flex-col gap-3 ${className}`}>
			<h1 className='px-1 text-xl font-semibold'>Resources</h1>
			{siteSelector}
			<Search onValueChange={setQuery} placeholder='Search resources and types' />
			<Card className='min-h-0 flex-1 overflow-y-auto'>
				<CardContent>
					{isLoading ? (
						<Skeleton className='h-48 w-full' />
					) : errorMessage ? (
						<p className='text-destructive text-sm'>{errorMessage}</p>
					) : (
						<div className='flex flex-col gap-1'>
							{warningMessage && (
								<p className='text-destructive px-3 pb-2 text-sm'>{warningMessage}</p>
							)}
							{site && onSelectSite && (
								<TreeNode
									isSelected={site.isSelected}
									label={site.label}
									onSelect={onSelectSite}
									sublabel={`Whole site · ${site.totalResourceCount} resources`}
								/>
							)}

							{groups.length === 0 && (
								<p className='text-muted-foreground px-3 py-2 text-sm'>
									{query.length > 0 ? 'Nothing matches that search.' : 'No resource types yet.'}
								</p>
							)}

							{groups.map((group) => {
								const typeId = group.resourceType.id;
								const isOpen = query.length > 0 || openTypeIds.has(typeId);
								const typeBadge = resourceTypeBadges
									? resourceTypeBadges.get(typeId)
									: group.totalResourceCount;
								return (
									<details key={typeId} open={isOpen}>
										<summary
											className={`flex cursor-pointer list-none items-center gap-1 rounded-md border px-2 py-2 text-left text-sm transition-colors [&::-webkit-details-marker]:hidden ${
												selectedResourceTypeId === typeId
													? 'border-primary bg-primary/5'
													: 'hover:bg-muted border-transparent'
											}`}
											onClick={(event) => {
												event.preventDefault();
												if (onSelectResourceType) onSelectResourceType(typeId);
												else toggle(typeId);
											}}
										>
											<button
												aria-expanded={isOpen}
												aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${group.resourceType.label}`}
												className='hover:bg-muted rounded p-0.5'
												onClick={(event) => {
													event.preventDefault();
													event.stopPropagation();
													toggle(typeId);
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
											{typeBadge !== undefined && (
												<Badge aria-label={badgeLabel(typeBadge)} variant='secondary'>
													{typeBadge}
												</Badge>
											)}
										</summary>

										{isOpen && (
											<div className='flex flex-col gap-0.5 pt-0.5'>
												{group.resources.length === 0 && (
													<p className='text-muted-foreground py-1 pl-9 text-sm'>
														No resources yet.
													</p>
												)}
												{group.resources.map((resource) => {
													const resourceBadge = resourceBadges?.get(resource.id);
													return (
														<TreeNode
															badge={resourceBadge}
															badgeLabel={
																resourceBadge === undefined ? undefined : badgeLabel(resourceBadge)
															}
															indented
															isSelected={selectedResourceId === resource.id}
															key={resource.id}
															label={resource.label}
															onSelect={() => onSelectResource(typeId, resource.id)}
															statusBadge={
																resource.status === 'active' ? undefined : resource.status
															}
														/>
													);
												})}
											</div>
										)}
									</details>
								);
							})}

							{onCreateResourceType && (
								<Button
									className='mt-2'
									onClick={onCreateResourceType}
									type='button'
									variant='outline'
								>
									<Icon name='Plus' />
									New resource type
								</Button>
							)}
						</div>
					)}
				</CardContent>
			</Card>
		</div>
	);
}

function filterGroups(
	resourceTypes: readonly ResourceType[],
	resourcesByTypeId: ReadonlyMap<string, readonly Resource[]>,
	query: string,
): TreeGroup[] {
	const needle = query.trim().toLowerCase();
	return [...resourceTypes]
		.sort((a, b) => a.label.localeCompare(b.label))
		.flatMap((resourceType) => {
			const allResources = [...(resourcesByTypeId.get(resourceType.id) ?? [])].sort((a, b) =>
				a.label.localeCompare(b.label),
			);
			if (
				needle === '' ||
				resourceType.label.toLowerCase().includes(needle) ||
				resourceType.key.toLowerCase().includes(needle)
			) {
				return [{ resourceType, resources: allResources, totalResourceCount: allResources.length }];
			}
			const matches = allResources.filter((resource) =>
				resource.label.toLowerCase().includes(needle),
			);
			return matches.length > 0
				? [{ resourceType, resources: matches, totalResourceCount: allResources.length }]
				: [];
		});
}

function resourceCountLabel(count: number): string {
	return `${count} ${count === 1 ? 'resource' : 'resources'}`;
}

function TreeNode({
	label,
	sublabel,
	statusBadge,
	badge,
	badgeLabel,
	isSelected,
	indented,
	onSelect,
}: {
	label: string;
	sublabel?: string;
	statusBadge?: string;
	badge?: number;
	badgeLabel?: string;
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
			{badge !== undefined && (
				<Badge aria-label={badgeLabel} variant='secondary'>
					{badge}
				</Badge>
			)}
		</button>
	);
}

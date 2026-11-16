import type { AvailabilityException, Rule } from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { Card, CardContent, Skeleton } from '@booking-core/ui';
import { useState } from 'react';
import { ResourceTreeSidebar } from '@/components/resources/resource-tree-sidebar';
import { groupRulesByOrigin } from './group-rules-by-origin';
import { ScopeDetail } from './scope-detail';
import { resolveScopeNode, type ScopeIndex, type ScopeNodeRef, SITE_NODE } from './scope-model';
import { type DrawerState, ScopeWorkspaceDrawer } from './scope-workspace-drawer';
import type { Feed } from './use-all-pages';
import { useScopeWorkspaceData } from './use-scope-workspace-data';

export function ScopeWorkspacePage() {
	const data = useScopeWorkspaceData();

	if (data.status === 'loading') {
		return (
			<Layout
				left={
					<>
						<h1 className='px-1 text-xl font-semibold'>Resources</h1>
						<Skeleton className='h-9 w-full' />
						<Skeleton className='min-h-0 w-full flex-1' />
					</>
				}
				right={<Skeleton className='h-full w-full' />}
			/>
		);
	}
	if (data.status === 'error') {
		return (
			<p className='text-destructive text-sm'>
				Couldn't load the resource workspace ({data.code}).
			</p>
		);
	}
	return <ReadyWorkspace blackouts={data.blackouts} index={data.index} rules={data.rules} />;
}

function ReadyWorkspace({
	index,
	rules,
	blackouts,
}: {
	index: ScopeIndex;
	rules: Feed<Rule>;
	blackouts: Feed<AvailabilityException>;
}) {
	const [selected, setSelected] = useState<ScopeNodeRef>(SITE_NODE);
	const [drawer, setDrawer] = useState<DrawerState>();

	const node = resolveScopeNode(selected, index);

	/** User selection only — the initial site selection at mount is not tracked. */
	function select(next: ScopeNodeRef) {
		setSelected(next);
		const nextGroups = groupRulesByOrigin(
			rules.items,
			resolveScopeNode(next, index),
			index.site.id,
		);
		trackEvent('scope_node_selected', {
			kind: next.kind,
			ruleCount: nextGroups.reduce((total, group) => total + group.rules.length, 0),
		});
	}

	return (
		<Layout
			left={
				<ResourceTreeSidebar
					onCreateResourceType={() => setDrawer({ kind: 'create-resource-type' })}
					onSelectResource={(resourceTypeId, resourceId) =>
						select({ kind: 'resource', resourceId, resourceTypeId })
					}
					onSelectResourceType={(resourceTypeId) => select({ kind: 'type', resourceTypeId })}
					onSelectSite={() => select(SITE_NODE)}
					resourceTypes={index.resourceTypes}
					resourcesByTypeId={index.resourcesByTypeId}
					selectedResourceId={selected.kind === 'resource' ? selected.resourceId : undefined}
					selectedResourceTypeId={selected.kind === 'type' ? selected.resourceTypeId : undefined}
					site={{
						isSelected: selected.kind === 'site',
						label: index.site.label,
						totalResourceCount: index.totalResourceCount,
					}}
				/>
			}
			right={
				<Card className='h-full'>
					<CardContent className='h-full overflow-y-auto'>
						<ScopeDetail
							blackouts={blackouts}
							index={index}
							node={node}
							onOpenDrawer={setDrawer}
							onSelect={select}
							rules={rules}
						/>
					</CardContent>
				</Card>
			}
		>
			<ScopeWorkspaceDrawer
				index={index}
				onClose={() => setDrawer(undefined)}
				onSelect={setSelected}
				state={drawer}
			/>
		</Layout>
	);
}

function Layout({
	left,
	right,
	children,
}: {
	left: React.ReactNode;
	right: React.ReactNode;
	children?: React.ReactNode;
}) {
	return (
		<div className='flex flex-col gap-4 lg:h-[calc(100svh-6rem)] lg:flex-row'>
			<div className='flex w-full shrink-0 flex-col gap-3 lg:w-80'>{left}</div>
			<div className='min-h-0 min-w-0 flex-1'>{right}</div>
			{children}
		</div>
	);
}

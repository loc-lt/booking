import type { AvailabilityException, Rule } from '@booking-core/api-client';
import { ResourceDetail } from './resource-detail';
import { ResourceTypeDetail } from './resource-type-detail';
import type { ScopeIndex, ScopeNode, ScopeNodeRef } from './scope-model';
import type { DrawerState } from './scope-workspace-drawer';
import { SiteDetail } from './site-detail';
import type { Feed } from './use-all-pages';

export interface DetailPaneProps {
	index: ScopeIndex;
	rules: Feed<Rule>;
	blackouts: Feed<AvailabilityException>;
	onSelect: (ref: ScopeNodeRef) => void;
	onOpenDrawer: (state: DrawerState) => void;
}

export function ScopeDetail({ node, ...props }: DetailPaneProps & { node: ScopeNode }) {
	switch (node.kind) {
		case 'site':
			return <SiteDetail {...props} site={node.site} />;
		case 'type':
			return <ResourceTypeDetail {...props} resourceType={node.resourceType} />;
		case 'resource':
			return (
				<ResourceDetail {...props} resource={node.resource} resourceType={node.resourceType} />
			);
	}
}

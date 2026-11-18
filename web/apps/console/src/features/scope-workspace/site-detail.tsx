import type { Site } from '@booking-core/api-client';
import { BlackoutsCard } from './blackouts-card';
import { blackoutsForNode } from './blackouts-for-node';
import { GoverningRulesCard } from './governing-rules-card';
import { countEnabledRules, groupRulesByOrigin } from './group-rules-by-origin';
import type { DetailPaneProps } from './scope-detail';
import { describeScopeNode, type ScopeNode } from './scope-model';

export function SiteDetail({
	site,
	index,
	rules,
	blackouts,
	onOpenDrawer,
}: DetailPaneProps & { site: Site }) {
	const node: ScopeNode = { kind: 'site', site };
	const { title, subtitle } = describeScopeNode(node);
	const groups = groupRulesByOrigin(rules.items, node, site.id);
	const upcoming = blackoutsForNode(blackouts.items, node, index, new Date());

	const facts = [
		{ label: 'Resource types', value: String(index.resourceTypes.length) },
		{ label: 'Resources', value: String(index.totalResourceCount) },
		{ label: 'Rules in effect', value: String(countEnabledRules(groups)) },
		{ label: 'Upcoming blackouts', value: String(upcoming.length) },
	];

	return (
		<div className='flex flex-col gap-4'>
			<div>
				<h2 className='text-lg font-semibold'>{title}</h2>
				<p className='text-muted-foreground text-sm'>{subtitle}</p>
			</div>

			<dl className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
				{facts.map((fact) => (
					<div className='rounded-lg border p-3' key={fact.label}>
						<dt className='text-muted-foreground text-xs'>{fact.label}</dt>
						<dd className='text-lg font-semibold'>{fact.value}</dd>
					</div>
				))}
			</dl>

			<GoverningRulesCard
				feed={rules}
				groups={groups}
				onNewRule={() => onOpenDrawer({ kind: 'create-rule', nodeRef: { kind: 'site' } })}
			/>

			<BlackoutsCard
				blackouts={upcoming}
				feed={blackouts}
				resourceLabel={(resourceId) => index.resourcesById.get(resourceId)?.label}
				resourceTypeLabel={(resourceTypeId) => index.resourceTypesById.get(resourceTypeId)?.label}
			/>
		</div>
	);
}

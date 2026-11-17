import type { Resource, ResourceType } from '@booking-core/api-client';
import { FieldValueView, isResourceScoped } from '@booking-core/custom-fields';
import { Badge, Card, CardContent, CardHeader, CardTitle, Icon } from '@booking-core/ui';
import { BlackoutsCard } from './blackouts-card';
import { blackoutsForNode } from './blackouts-for-node';
import { GoverningRulesCard } from './governing-rules-card';
import { groupRulesByOrigin } from './group-rules-by-origin';
import { ResourceHoursCard } from './resource-hours-card';
import { PolicyFacts } from './resource-type-detail';
import type { DetailPaneProps } from './scope-detail';
import { referenceOptionsFrom, type ScopeNode } from './scope-model';

export function ResourceDetail({
	resource,
	resourceType,
	index,
	rules,
	blackouts,
	onSelect,
	onOpenDrawer,
}: DetailPaneProps & { resource: Resource; resourceType: ResourceType }) {
	const node: ScopeNode = { kind: 'resource', resource, resourceType };
	const groups = groupRulesByOrigin(rules.items, node, index.site.id);
	const upcoming = blackoutsForNode(blackouts.items, node, index, new Date());
	const resourceFields = resourceType.fields.filter(isResourceScoped);

	return (
		<div className='flex flex-col gap-4'>
			<div>
				<button
					className='text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm transition-colors'
					onClick={() => onSelect({ kind: 'type', resourceTypeId: resourceType.id })}
					type='button'
				>
					<Icon name='ChevronLeft' />
					{resourceType.label}
				</button>
				<h2 className='flex items-center gap-2 text-lg font-semibold'>
					{resource.label}
					<Badge variant={resource.status === 'active' ? 'secondary' : 'outline'}>
						{resource.status}
					</Badge>
				</h2>
			</div>

			<Card>
				<CardHeader>
					<CardTitle>Custom field values</CardTitle>
				</CardHeader>
				<CardContent className='flex flex-col gap-1'>
					{resourceFields.length === 0 ? (
						<p className='text-muted-foreground text-sm'>No custom fields for this type.</p>
					) : (
						resourceFields.map((field) => (
							<FieldValueView
								field={field}
								key={field.key}
								referenceOptions={referenceOptionsFrom(index)}
								value={resource.customFieldValues[field.key]}
							/>
						))
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle className='flex items-center gap-2'>
						Booking policies
						<Badge variant='outline'>from type: {resourceType.label}</Badge>
					</CardTitle>
				</CardHeader>
				<CardContent>
					<PolicyFacts resourceType={resourceType} />
				</CardContent>
			</Card>

			<GoverningRulesCard
				feed={rules}
				groups={groups}
				onNewRule={() =>
					onOpenDrawer({
						kind: 'create-rule',
						nodeRef: {
							kind: 'resource',
							resourceId: resource.id,
							resourceTypeId: resourceType.id,
						},
					})
				}
			/>

			<BlackoutsCard
				blackouts={upcoming}
				feed={blackouts}
				resourceLabel={(resourceId) => index.resourcesById.get(resourceId)?.label}
				resourceTypeLabel={(resourceTypeId) => index.resourceTypesById.get(resourceTypeId)?.label}
			/>

			<ResourceHoursCard key={resource.id} resource={resource} />
		</div>
	);
}

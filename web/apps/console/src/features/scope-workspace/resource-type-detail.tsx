import {
	ApiError,
	getListRulesQueryKey,
	type ResourceType,
	type Rule,
	useUpdateRule,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { FIELD_SCOPE_LABELS, fieldScope } from '@booking-core/custom-fields';
import { Badge, Card, CardAction, CardContent, CardHeader, CardTitle } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { EditorAction } from '../../components/editor-action';
import { FormAssignmentCard } from '../forms/form-assignment';
import { BlackoutsCard } from './blackouts-card';
import { blackoutsForNode } from './blackouts-for-node';
import { availabilitySummary } from './config-summaries';
import { DeleteResourceAction } from './delete-resource-action';
import { GoverningRulesCard } from './governing-rules-card';
import { groupRulesByOrigin } from './group-rules-by-origin';
import { ResourceTypeServicesCard } from './resource-extras-card';
import { ResourceListCard } from './resource-list-card';
import type { DetailPaneProps } from './scope-detail';
import type { ScopeNode } from './scope-model';

export function ResourceTypeDetail({
	resourceType,
	index,
	rules,
	blackouts,
	onSelect,
	onOpenDrawer,
}: DetailPaneProps & { resourceType: ResourceType }) {
	const queryClient = useQueryClient();
	const updateRule = useUpdateRule();
	const node: ScopeNode = { kind: 'type', resourceType };
	const groups = groupRulesByOrigin(rules.items, node, index.site.id);
	const upcoming = blackoutsForNode(blackouts.items, node, index, new Date());

	function handleToggleRuleEnabled(rule: Rule, enabled: boolean) {
		updateRule.mutate(
			{
				ruleId: rule.id,
				data: {
					baseVersion: rule.version,
					label: rule.label,
					priority: rule.priority,
					when: rule.when ?? null,
					enabled,
				},
			},
			{
				onSuccess: () => {
					trackEvent('rule_enabled_changed', {
						consequence: rule.consequence,
						enabled,
						scope: 'resource_type',
					});
					return queryClient.invalidateQueries({ queryKey: getListRulesQueryKey() });
				},
				onError: (error) => {
					if (error instanceof ApiError && error.code === 'STALE_VERSION') {
						queryClient.invalidateQueries({ queryKey: getListRulesQueryKey() });
					}
				},
			},
		);
	}

	const toggleError =
		updateRule.error instanceof ApiError
			? updateRule.error.code === 'STALE_VERSION'
				? 'Someone else changed this rule. Its latest state has been reloaded.'
				: `Couldn't update the rule (${updateRule.error.code}).`
			: updateRule.error
				? "Couldn't update the rule (UNKNOWN_ERROR)."
				: undefined;

	return (
		<div className='flex flex-col gap-4'>
			<div className='flex flex-wrap items-center justify-between gap-3'>
				<div>
					<h2 className='flex items-center gap-2 text-lg font-semibold'>
						{resourceType.label}
						<Badge variant='secondary'>{resourceType.key}</Badge>
					</h2>
				</div>
				<div className='flex flex-wrap items-center gap-2'>
					<EditorAction
						action='edit'
						subject='resource type'
						onClick={() =>
							onOpenDrawer({ kind: 'edit-resource-type', resourceTypeId: resourceType.id })
						}
					/>
					<DeleteResourceAction
						key={resourceType.id}
						kind='resource type'
						id={resourceType.id}
						name={resourceType.label}
						onDeleted={() => onSelect({ kind: 'site' })}
					/>
				</div>
			</div>

			<Card>
				<CardHeader className='flex flex-wrap items-center justify-between gap-3'>
					<CardTitle>Booking policies</CardTitle>
					<CardAction>
						<EditorAction
							action='edit'
							subject='policies'
							onClick={() =>
								onOpenDrawer({ kind: 'edit-policies', resourceTypeId: resourceType.id })
							}
						/>
					</CardAction>
				</CardHeader>
				<CardContent className='flex flex-col gap-3'>
					<PolicyFacts resourceType={resourceType} />
					<div className='border-t pt-3'>
						<p className='mb-2 text-sm font-medium'>Custom fields</p>
						{resourceType.fields.length === 0 ? (
							<p className='text-muted-foreground text-sm'>
								No custom fields yet. Add them in Edit resource type.
							</p>
						) : (
							<ul className='flex flex-wrap gap-2'>
								{resourceType.fields.map((field) => (
									<li key={field.key}>
										<Badge variant='outline'>
											{field.label} ({field.type}
											{field.required ? ', required' : ''}, {FIELD_SCOPE_LABELS[fieldScope(field)]})
										</Badge>
									</li>
								))}
							</ul>
						)}
					</div>
				</CardContent>
			</Card>

			<GoverningRulesCard
				editableOrigin='type'
				feed={rules}
				groups={groups}
				isToggling={updateRule.isPending}
				onNewRule={() =>
					onOpenDrawer({
						kind: 'create-rule',
						nodeRef: { kind: 'type', resourceTypeId: resourceType.id },
					})
				}
				onToggleRuleEnabled={handleToggleRuleEnabled}
				toggleError={toggleError}
			/>

			<ResourceTypeServicesCard
				key={`${resourceType.id}/${index.site.id}`}
				resourceTypeId={resourceType.id}
				siteId={index.site.id}
			/>

			<FormAssignmentCard key={resourceType.id} resourceType={resourceType} />
			<BlackoutsCard
				blackouts={upcoming}
				feed={blackouts}
				resourceLabel={(resourceId) => index.resourcesById.get(resourceId)?.label}
				resourceTypeLabel={(resourceTypeId) => index.resourceTypesById.get(resourceTypeId)?.label}
			/>

			<ResourceListCard
				key={`${resourceType.id}/${index.site.id}`}
				resourceTypeId={resourceType.id}
				resourceTypeName={resourceType.label}
				siteId={index.site.id}
				siteName={index.site.name}
				onAdd={() => onOpenDrawer({ kind: 'create-resource', resourceTypeId: resourceType.id })}
				onOpen={(resource) =>
					onSelect({ kind: 'resource', resourceId: resource.id, resourceTypeId: resourceType.id })
				}
			/>
		</div>
	);
}

export function PolicyFacts({ resourceType }: { resourceType: ResourceType }) {
	const { availabilityConfig, flowConfig } = resourceType;
	const facts = [
		{ label: 'Slots', value: availabilitySummary(availabilityConfig) },
		{
			label: 'Confirmation',
			value: flowConfig.confirmation === 'instant' ? 'Instant' : 'Needs approval',
		},
		{
			label: 'Check-in',
			value: flowConfig.checkIn.required
				? `Required · opens ${flowConfig.checkIn.opensMinutesBefore} min before · no-show after ${flowConfig.checkIn.noShowAfterMinutes} min`
				: 'Not required',
		},
		{
			label: 'Cancellation',
			value: `Until ${flowConfig.cancellation.allowedUntilMinutesBefore} min before start`,
		},
		{
			label: 'Payment',
			value:
				flowConfig.payment?.mode === 'none' && flowConfig.payment.amountMinor
					? `Free by default · rules may charge ${flowConfig.payment.amountMinor.toLocaleString()} minor units · ${flowConfig.payment.holdMinutes ?? 1}-min hold`
					: flowConfig.payment
						? `${flowConfig.payment.mode} · ${(flowConfig.payment.amountMinor ?? 0).toLocaleString()} minor units · ${flowConfig.payment.holdMinutes ?? 1}-min hold`
						: 'Free',
		},
	];

	return (
		<dl className='flex flex-col gap-1 text-sm'>
			{facts.map((fact) => (
				<div className='flex items-baseline gap-2' key={fact.label}>
					<dt className='text-muted-foreground w-28 shrink-0'>{fact.label}</dt>
					<dd>{fact.value}</dd>
				</div>
			))}
		</dl>
	);
}

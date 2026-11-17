import {
	ApiError,
	getListRulesQueryKey,
	type Rule,
	useDeleteRule,
	useListResources,
	useListResourceTypes,
	useListRules,
	useUpdateRule,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { RuleCard, type SiteOption } from '@booking-core/rules-editor';
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	ConfirmationModal,
	Skeleton,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ruleMutationError } from './rule-error';
import { RuleForm } from './rule-form';

export function RulesList({ siteOptions }: { siteOptions: SiteOption[] }) {
	const queryClient = useQueryClient();
	const rulesQuery = useListRules();
	const resourceTypesQuery = useListResourceTypes();
	const resourcesQuery = useListResources();
	const updateRule = useUpdateRule();
	const deleteRule = useDeleteRule();
	const [editingRuleId, setEditingRuleId] = useState<string>();
	const [deletingRule, setDeletingRule] = useState<Rule>();

	const resourceTypeOptions = (resourceTypesQuery.data?.data ?? []).map((type) => ({
		value: type.id,
		label: type.label,
	}));
	const resourceTypeLabelsById = new Map(resourceTypeOptions.map((o) => [o.value, o.label]));
	const resourceOptions = (resourcesQuery.data?.data ?? []).map((resource) => ({
		value: resource.id,
		label: resource.label,
		resourceTypeId: resource.resourceTypeId,
	}));
	const resourceLabelsById = new Map(resourceOptions.map((o) => [o.value, o.label]));
	const siteLabelsById = new Map(siteOptions.map((o) => [o.value, o.label]));

	function invalidate() {
		queryClient.invalidateQueries({ queryKey: getListRulesQueryKey() });
	}

	function handleToggleEnabled(rule: Rule, enabled: boolean) {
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
			{ onSuccess: invalidate },
		);
	}

	function handleDelete() {
		if (!deletingRule) return;
		deleteRule.mutate(
			{ ruleId: deletingRule.id },
			{
				onSuccess: () => {
					setDeletingRule(undefined);
					invalidate();
				},
			},
		);
	}

	if (rulesQuery.isPending || resourceTypesQuery.isPending || resourcesQuery.isPending) {
		return (
			<div className='flex flex-col gap-2'>
				<Skeleton className='h-24 w-full' />
				<Skeleton className='h-24 w-full' />
			</div>
		);
	}

	if (rulesQuery.error || resourceTypesQuery.error || resourcesQuery.error) {
		const error = rulesQuery.error ?? resourceTypesQuery.error ?? resourcesQuery.error;
		return (
			<p className='text-destructive text-sm'>
				Couldn't load rules ({error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'}).
			</p>
		);
	}

	if (rulesQuery.data.data.length === 0) {
		return <p className='text-muted-foreground text-sm'>No rules yet.</p>;
	}

	return (
		<div className='flex flex-col gap-3'>
			{updateRule.error && !editingRuleId && (
				<p className='text-destructive text-sm'>
					{updateRule.error instanceof ApiError && updateRule.error.code === 'STALE_VERSION'
						? 'Someone else changed this rule — reload to see their change.'
						: ruleMutationError(updateRule.error, "Couldn't update the rule")}
				</p>
			)}
			{rulesQuery.data.data.map((rule) =>
				editingRuleId === rule.id ? (
					<Card key={rule.id}>
						<CardHeader>
							<CardTitle>Edit rule</CardTitle>
						</CardHeader>
						<CardContent>
							<RuleForm
								isSubmitting={updateRule.isPending}
								onCancel={() => setEditingRuleId(undefined)}
								onSubmit={(values) => {
									updateRule.mutate(
										{
											ruleId: rule.id,
											data: { baseVersion: rule.version, ...values },
										},
										{
											onSuccess: () => {
												trackEvent('rule_published', { consequence: values.consequence });
												setEditingRuleId(undefined);
												invalidate();
											},
										},
									);
								}}
								resourceOptions={resourceOptions}
								resourceTypeOptions={resourceTypeOptions}
								rule={rule}
								siteOptions={siteOptions}
								submitError={
									updateRule.error instanceof ApiError
										? updateRule.error.code === 'STALE_VERSION'
											? 'Someone else changed this rule — reload to see their change.'
											: ruleMutationError(updateRule.error, "Couldn't save the rule")
										: undefined
								}
							/>
						</CardContent>
					</Card>
				) : (
					<RuleCard
						isToggling={updateRule.isPending}
						key={rule.id}
						onDelete={() => setDeletingRule(rule)}
						onEdit={() => setEditingRuleId(rule.id)}
						onToggleEnabled={(enabled) => handleToggleEnabled(rule, enabled)}
						resourceLabel={
							rule.scope.resourceId ? resourceLabelsById.get(rule.scope.resourceId) : undefined
						}
						resourceTypeLabel={
							rule.scope.resourceTypeId
								? resourceTypeLabelsById.get(rule.scope.resourceTypeId)
								: undefined
						}
						rule={rule}
						siteLabel={rule.scope.siteId ? siteLabelsById.get(rule.scope.siteId) : undefined}
					/>
				),
			)}

			<ConfirmationModal
				cancelLabel='Keep rule'
				confirmLabel='Delete'
				dangerous
				description='Bookings already made keep the config they were made under — this only stops the rule from applying to new ones.'
				isConfirming={deleteRule.isPending}
				onConfirm={handleDelete}
				onOpenChange={(open) => !open && setDeletingRule(undefined)}
				open={Boolean(deletingRule)}
				title={`Delete "${deletingRule?.label}"?`}
			/>
		</div>
	);
}

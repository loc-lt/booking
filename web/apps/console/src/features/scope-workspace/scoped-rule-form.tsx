import { ApiError, useCreateRule } from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { useQueryClient } from '@tanstack/react-query';
import { RuleForm } from '@/features/rules';
import { type ScopeIndex, type ScopeNode, scopeOf } from './scope-model';
import { SCOPE_WORKSPACE_KEYS } from './use-scope-workspace-data';

export function ScopedRuleForm({
	node,
	index,
	onCreated,
}: {
	node: ScopeNode;
	index: ScopeIndex;
	onCreated: () => void;
}) {
	const queryClient = useQueryClient();
	const createRule = useCreateRule();

	return (
		<RuleForm
			isSubmitting={createRule.isPending}
			lockedScope={scopeOf(node)}
			onSubmit={(values) => {
				createRule.mutate(
					{ data: values },
					{
						onSuccess: () => {
							trackEvent('rule_published', { consequence: values.consequence });
							queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.rules });
							onCreated();
						},
					},
				);
			}}
			resourceOptions={[...index.resourcesById.values()].map((resource) => ({
				value: resource.id,
				label: resource.label,
				resourceTypeId: resource.resourceTypeId,
			}))}
			resourceTypeOptions={index.resourceTypes.map((type) => ({
				value: type.id,
				label: type.label,
			}))}
			siteOptions={[{ value: index.site.id, label: index.site.label }]}
			submitError={
				createRule.error instanceof ApiError
					? `Couldn't create the rule (${createRule.error.code}).`
					: undefined
			}
		/>
	);
}

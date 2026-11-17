import {
	ApiError,
	getListRulesQueryKey,
	useCreateRule,
	useListResources,
	useListResourceTypes,
	useListSites,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { AiRuleAssistant, type ParsedRuleDraft } from '@booking-core/rules-editor';
import { Card, CardContent, CardHeader, CardTitle } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RuleForm } from './rule-form';
import { RulesList } from './rules-list';

export function RulesPage() {
	const queryClient = useQueryClient();
	const createRule = useCreateRule();
	const resourceTypesQuery = useListResourceTypes();
	const resourcesQuery = useListResources();
	const sitesQuery = useListSites({ limit: 100 });
	const [aiDraft, setAiDraft] = useState<ParsedRuleDraft>();
	// RuleForm only applies its default values on mount, so a fresh AI draft
	// needs a remount (via a changing key) to actually take effect.
	const [formKey, setFormKey] = useState(0);
	const resourceTypeOptions = (resourceTypesQuery.data?.data ?? []).map((type) => ({
		value: type.id,
		label: type.label,
	}));
	const sites = sitesQuery.data?.data ?? [];
	const siteOptions = sites.map((site) => ({
		value: site.id,
		label: `${site.name}${site.status === 'closed' ? ' (closed)' : ''}`,
	}));
	const siteNamesById = new Map(sites.map((site) => [site.id, site.name]));
	const resourceOptions = (resourcesQuery.data?.data ?? []).map((resource) => ({
		value: resource.id,
		label: `${siteNamesById.get(resource.siteId) ?? 'Unknown site'} · ${resource.label}`,
		resourceTypeId: resource.resourceTypeId,
	}));

	return (
		<div className='mx-auto flex max-w-3xl flex-col gap-6'>
			<h1 className='text-xl font-semibold'>Rules</h1>

			<AiRuleAssistant
				onGenerate={(draft) => {
					trackEvent('rule_ai_draft_generated', { consequence: draft.consequence });
					setAiDraft(draft);
					setFormKey((key) => key + 1);
				}}
			/>

			<Card>
				<CardHeader>
					<CardTitle>New rule</CardTitle>
				</CardHeader>
				<CardContent>
					<RuleForm
						key={formKey}
						initialDraft={aiDraft}
						isSubmitting={createRule.isPending}
						onSubmit={(values) => {
							createRule.mutate(
								{ data: values },
								{
									onSuccess: () => {
										trackEvent('rule_published', { consequence: values.consequence });
										setAiDraft(undefined);
										setFormKey((key) => key + 1);
										queryClient.invalidateQueries({ queryKey: getListRulesQueryKey() });
									},
								},
							);
						}}
						resourceOptions={resourceOptions}
						resourceTypeOptions={resourceTypeOptions}
						siteOptions={siteOptions}
						submitError={
							createRule.error instanceof ApiError
								? `Couldn't create the rule (${createRule.error.code}).`
								: undefined
						}
					/>
				</CardContent>
			</Card>

			<RulesList siteOptions={siteOptions} />
		</div>
	);
}

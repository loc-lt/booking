import {
	ApiError,
	getListRulesQueryKey,
	useCreateRule,
	useListResources,
	useListResourceTypes,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { AiRuleAssistant, type ParsedRuleDraft } from '@booking-core/rules-editor';
import { Card, CardContent, CardHeader, CardTitle } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RuleForm } from './rule-form';
import { RulesList } from './rules-list';

// A site picker isn't built yet (see resource-type-card.tsx's own copy of
// this), so rules can only be scoped to this fixed demo site.
const DEMO_SITE_ID = '0193f4c2-8b4c-7d4f-9f3b-2a0c7d6e5f4b';
const SITE_OPTIONS = [{ value: DEMO_SITE_ID, label: 'Main site' }];

export function RulesPage() {
	const queryClient = useQueryClient();
	const createRule = useCreateRule();
	const resourceTypesQuery = useListResourceTypes();
	const resourcesQuery = useListResources();
	const [aiDraft, setAiDraft] = useState<ParsedRuleDraft>();
	// RuleForm only applies its default values on mount, so a fresh AI draft
	// needs a remount (via a changing key) to actually take effect.
	const [formKey, setFormKey] = useState(0);
	const resourceTypeOptions = (resourceTypesQuery.data?.data ?? []).map((type) => ({
		value: type.id,
		label: type.label,
	}));
	const resourceOptions = (resourcesQuery.data?.data ?? []).map((resource) => ({
		value: resource.id,
		label: resource.label,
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
										trackEvent('rule_published', {
											consequence: values.consequence,
											previewUsed: true,
										});
										setAiDraft(undefined);
										setFormKey((key) => key + 1);
										queryClient.invalidateQueries({ queryKey: getListRulesQueryKey() });
									},
								},
							);
						}}
						resourceOptions={resourceOptions}
						resourceTypeOptions={resourceTypeOptions}
						siteOptions={SITE_OPTIONS}
						submitError={
							createRule.error instanceof ApiError
								? `Couldn't create the rule (${createRule.error.code}).`
								: undefined
						}
					/>
				</CardContent>
			</Card>

			<RulesList siteOptions={SITE_OPTIONS} />
		</div>
	);
}

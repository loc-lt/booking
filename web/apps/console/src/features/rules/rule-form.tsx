import {
	type CreateRuleRequest,
	type Rule,
	type RuleConsequence,
	type RuleScope,
	schemas,
	useRuleImpact,
} from '@booking-core/api-client';
import {
	compileCondition,
	formatRuleScope,
	type ParsedRuleDraft,
	parseCondition,
	type ResourceOption,
	type ResourceTypeOption,
	type RuleConditionClause,
	RuleConditionFields,
	RuleImpactPanel,
	RuleScopeFields,
	type SiteOption,
} from '@booking-core/rules-editor';
import {
	Button,
	Checkbox,
	ClearableInput,
	Icon,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

const CONSEQUENCE_ITEMS: { value: RuleConsequence; label: string }[] = [
	{ value: 'deny', label: 'Deny the booking' },
	{ value: 'require_approval', label: 'Require approval' },
	{ value: 'require_payment', label: 'Require payment' },
];

const formSchema = schemas.createRuleBody.omit({ when: true }).extend({
	label: z.string().min(1, 'Label is required'),
});

type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

/** `CreateRuleRequest` with `enabled` guaranteed present — the zod schema defaults it, so a submitted form always has one. */
export type RuleFormValues = CreateRuleRequest & { enabled: boolean };

export function defaultValuesFor(
	rule?: Rule,
	initialDraft?: ParsedRuleDraft,
	lockedScope?: RuleScope,
): FormInput {
	return {
		label: initialDraft?.label ?? rule?.label ?? '',
		scope: rule?.scope ?? lockedScope ?? {},
		consequence: initialDraft?.consequence ?? rule?.consequence ?? 'deny',
		priority: rule?.priority ?? 0,
		enabled: rule?.enabled ?? true,
	};
}

/**
 * Creates or edits one rule: scope + condition + consequence + priority — a
 * matching condition denies the booking, requires approval, or requires
 * payment, chosen directly rather than through a pipeline "stage"
 * (docs/domain/rules.md).
 * Scope and consequence are fixed once a rule exists, so editing shows them
 * as plain text instead of the create-time pickers.
 */
export function RuleForm({
	rule,
	initialDraft,
	lockedScope,
	resourceTypeOptions,
	resourceOptions = [],
	siteOptions = [],
	onSubmit,
	onCancel,
	isSubmitting,
	submitError,
}: {
	rule?: Rule;
	/** Pre-fills a new rule from the AI assistant's parsed draft (create mode only — ignored when editing an existing rule). */
	initialDraft?: ParsedRuleDraft;
	/**
	 * Locks the new rule to this scope: the picker is hidden and this value is
	 * submitted regardless of form state. Ignored when `rule` is set — an
	 * existing rule's scope is already fixed.
	 */
	lockedScope?: RuleScope;
	resourceTypeOptions: ResourceTypeOption[];
	resourceOptions?: ResourceOption[];
	siteOptions?: SiteOption[];
	onSubmit: (values: RuleFormValues) => void;
	onCancel?: () => void;
	isSubmitting: boolean;
	submitError?: string;
}) {
	const mode = rule ? 'edit' : 'create';
	const idPrefix = rule ? `edit-rule-${rule.id}` : 'create-rule';
	const fixedScope = rule?.scope ?? lockedScope;
	const [conditionClauses, setConditionClauses] = useState<RuleConditionClause[]>(
		() => initialDraft?.conditionClauses ?? parseCondition(rule?.when),
	);
	const ruleImpact = useRuleImpact();
	const {
		control,
		register,
		handleSubmit,
		setValue,
		watch,
		formState: { errors },
	} = useForm<FormInput, unknown, FormOutput>({
		resolver: zodResolver(formSchema),
		defaultValues: defaultValuesFor(rule, initialDraft, lockedScope),
	});
	const label = watch('label');

	const submit = handleSubmit((values) => {
		// A locked scope can't be defeated by stale form state.
		onSubmit({
			...values,
			scope: fixedScope ?? values.scope,
			when: compileCondition(conditionClauses),
		});
	});

	return (
		<form onSubmit={submit} className='flex flex-col gap-4'>
			<div className='min-w-0 space-y-1'>
				<Label htmlFor={`${idPrefix}-label`}>Label</Label>
				<ClearableInput
					id={`${idPrefix}-label`}
					clearLabel='Clear'
					onClear={() => setValue('label', '', { shouldDirty: true, shouldValidate: true })}
					placeholder='Guests book at most 2 hours'
					value={label}
					{...register('label')}
				/>
				{errors.label && <p className='text-destructive text-sm'>{errors.label.message}</p>}
			</div>

			{fixedScope ? (
				<div className='space-y-1'>
					<p className='text-sm font-medium'>Applies to</p>
					<p className='text-muted-foreground text-sm'>
						{formatRuleScope(fixedScope, {
							resourceTypeLabel: resourceTypeOptions.find(
								(o) => o.value === fixedScope.resourceTypeId,
							)?.label,
							resourceLabel: resourceOptions.find((o) => o.value === fixedScope.resourceId)?.label,
							siteLabel: siteOptions.find((o) => o.value === fixedScope.siteId)?.label,
						})}{' '}
						{rule ? '— fixed when the rule was created.' : '— set by the current selection.'}
					</p>
				</div>
			) : (
				<Controller
					control={control}
					name='scope'
					render={({ field }) => (
						<RuleScopeFields
							idPrefix={idPrefix}
							onChange={field.onChange}
							resourceOptions={resourceOptions}
							resourceTypeOptions={resourceTypeOptions}
							siteOptions={siteOptions}
							value={field.value as RuleScope}
						/>
					)}
				/>
			)}

			<RuleConditionFields
				idPrefix={idPrefix}
				onChange={setConditionClauses}
				value={conditionClauses}
			/>

			{mode === 'create' ? (
				<div className='space-y-1'>
					<Label htmlFor={`${idPrefix}-consequence`}>
						What happens when these conditions match?
					</Label>
					<Controller
						control={control}
						name='consequence'
						render={({ field }) => (
							<Select
								items={CONSEQUENCE_ITEMS}
								onValueChange={(next) => field.onChange(next ?? 'deny')}
								value={field.value}
							>
								<SelectTrigger id={`${idPrefix}-consequence`} className='w-full'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{CONSEQUENCE_ITEMS.map((item) => (
										<SelectItem key={item.value} value={item.value}>
											{item.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}
					/>
				</div>
			) : (
				<p className='text-muted-foreground text-sm'>
					When these conditions match:{' '}
					{CONSEQUENCE_ITEMS.find((item) => item.value === rule?.consequence)?.label} — fixed when
					the rule was created.
				</p>
			)}

			<div className='flex items-end gap-6'>
				<div className='w-32 space-y-1'>
					<Label htmlFor={`${idPrefix}-priority`}>Priority</Label>
					<Input
						id={`${idPrefix}-priority`}
						type='number'
						{...register('priority', { valueAsNumber: true })}
					/>
				</div>

				<div className='flex h-8 items-center gap-2 text-sm'>
					<Controller
						control={control}
						name='enabled'
						render={({ field }) => (
							<Checkbox
								checked={field.value}
								id={`${idPrefix}-enabled`}
								onCheckedChange={(checked) => field.onChange(Boolean(checked))}
							/>
						)}
					/>
					<Label htmlFor={`${idPrefix}-enabled`}>Enabled</Label>
				</div>
			</div>

			<RuleImpactPanel
				draft={{
					scope: (fixedScope ?? watch('scope')) as RuleScope,
					consequence: watch('consequence'),
					when: compileCondition(conditionClauses),
				}}
				idPrefix={idPrefix}
				onCheckImpact={(request) => ruleImpact.mutateAsync({ data: request })}
			/>

			{submitError && <p className='text-destructive text-sm'>{submitError}</p>}

			<div className='flex gap-2'>
				<Button disabled={isSubmitting} type='submit'>
					<Icon isLoading={isSubmitting} name={mode === 'create' ? 'Plus' : 'Check'} />
					{isSubmitting ? 'Saving…' : mode === 'create' ? 'Create rule' : 'Save'}
				</Button>
				{onCancel && (
					<Button onClick={onCancel} type='button' variant='ghost'>
						<Icon name='X' />
						Cancel
					</Button>
				)}
			</div>
		</form>
	);
}

import type { Rule } from '@booking-core/api-client';
import { formatRuleCondition, formatRuleConsequence } from '@booking-core/rules-editor';
import {
	Badge,
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
	Checkbox,
	Label,
	Skeleton,
} from '@booking-core/ui';
import { ManagementLink } from '@/components/management-link';
import { EditorAction } from '../../components/editor-action';
import type { RuleOrigin, RuleOriginGroup } from './group-rules-by-origin';
import type { Feed } from './use-all-pages';

/** Only rules owned by `editableOrigin` can be changed here; inherited rules stay read-only. */
export function GoverningRulesCard({
	groups,
	feed,
	onNewRule,
	editableOrigin,
	onToggleRuleEnabled,
	isToggling,
	toggleError,
}: {
	groups: readonly RuleOriginGroup[];
	feed: Feed<Rule>;
	onNewRule: () => void;
	editableOrigin?: RuleOrigin;
	onToggleRuleEnabled?: (rule: Rule, enabled: boolean) => void;
	isToggling?: boolean;
	toggleError?: string;
}) {
	const ruleCount = groups.reduce((total, group) => total + group.rules.length, 0);

	return (
		<Card>
			<CardHeader className='flex flex-wrap items-center justify-between gap-3'>
				<CardTitle>Rules that apply here</CardTitle>
				<CardAction className='flex flex-wrap items-center gap-3'>
					<EditorAction action='add' subject='rule' onClick={onNewRule} />
					<ManagementLink to='/rules' />
				</CardAction>
			</CardHeader>
			<CardContent className='flex flex-col gap-4'>
				{feed.isPending ? (
					<div className='flex flex-col gap-2'>
						<Skeleton className='h-12 w-full' />
						<Skeleton className='h-12 w-full' />
					</div>
				) : feed.errorCode ? (
					<p className='text-destructive text-sm'>Couldn't load rules ({feed.errorCode}).</p>
				) : groups.length === 0 ? (
					<p className='text-muted-foreground text-sm'>No rules apply here yet.</p>
				) : (
					<>
						<p className='text-muted-foreground text-sm'>
							{ruleCount === 1 ? '1 rule' : `${ruleCount} rules`}, evaluated together.
						</p>
						{toggleError && (
							<p className='text-destructive text-sm' role='alert'>
								{toggleError}
							</p>
						)}
						{groups.map((group) => (
							<div className='flex flex-col gap-2' key={group.origin}>
								<Badge variant='secondary'>{group.label}</Badge>
								{group.rules.map((rule) => (
									<GoverningRuleRow
										isToggling={isToggling}
										key={rule.id}
										onToggleEnabled={
											group.origin === editableOrigin && onToggleRuleEnabled
												? (enabled) => onToggleRuleEnabled(rule, enabled)
												: undefined
										}
										rule={rule}
									/>
								))}
							</div>
						))}
						<p className='text-muted-foreground border-t pt-3 text-xs'>
							Deny beats approval; higher priority runs first.
						</p>
					</>
				)}
			</CardContent>
		</Card>
	);
}

function GoverningRuleRow({
	rule,
	onToggleEnabled,
	isToggling,
}: {
	rule: Rule;
	onToggleEnabled?: (enabled: boolean) => void;
	isToggling?: boolean;
}) {
	return (
		<div
			className={`flex flex-col gap-0.5 rounded-md border px-3 py-2 text-sm ${
				rule.enabled ? '' : 'opacity-60'
			}`}
		>
			<div className='flex items-center gap-2'>
				<span className='min-w-0 flex-1 truncate font-medium'>{rule.label}</span>
				{onToggleEnabled ? (
					<div className='flex items-center gap-1.5'>
						<Checkbox
							checked={rule.enabled}
							disabled={isToggling}
							id={`governing-rule-${rule.id}-enabled`}
							onCheckedChange={(checked) => onToggleEnabled(Boolean(checked))}
						/>
						<Label htmlFor={`governing-rule-${rule.id}-enabled`}>Enabled</Label>
					</div>
				) : (
					!rule.enabled && <Badge variant='outline'>off</Badge>
				)}
				<span className='text-muted-foreground text-xs'>Priority {rule.priority}</span>
			</div>
			<span className='text-muted-foreground text-xs'>
				{formatRuleCondition(rule.when)} → {formatRuleConsequence(rule.consequence)}
			</span>
		</div>
	);
}

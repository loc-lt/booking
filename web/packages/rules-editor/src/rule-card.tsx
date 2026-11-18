import type { Rule } from '@booking-core/api-client';
import {
	Badge,
	Button,
	Card,
	CardContent,
	CardHeader,
	CardTitle,
	Checkbox,
	Icon,
	Label,
} from '@booking-core/ui';
import { formatRuleCondition, formatRuleConsequence, formatRuleScope } from './rule-summary';

/** One rule in the list: its scope, condition and consequence in plain language, with edit/delete/enable actions. */
export function RuleCard({
	rule,
	resourceTypeLabel,
	resourceLabel,
	siteLabel,
	onEdit,
	onDelete,
	onToggleEnabled,
	isToggling,
}: {
	rule: Rule;
	resourceTypeLabel?: string;
	resourceLabel?: string;
	siteLabel?: string;
	onEdit: () => void;
	onDelete: () => void;
	onToggleEnabled: (enabled: boolean) => void;
	isToggling?: boolean;
}) {
	return (
		<Card className={rule.enabled ? undefined : 'opacity-60'}>
			<CardHeader>
				<div className='flex items-center justify-between gap-2'>
					<CardTitle>{rule.label}</CardTitle>
					<div className='flex items-center gap-2'>
						<div className='flex items-center gap-1.5 text-sm'>
							<Checkbox
								checked={rule.enabled}
								disabled={isToggling}
								id={`rule-${rule.id}-enabled`}
								onCheckedChange={(checked) => onToggleEnabled(Boolean(checked))}
							/>
							<Label htmlFor={`rule-${rule.id}-enabled`}>Enabled</Label>
						</div>
						<Button onClick={onEdit} size='sm' type='button' variant='outline'>
							<Icon name='Pencil' />
							Edit
						</Button>
						<Button onClick={onDelete} size='sm' type='button' variant='ghost'>
							<Icon name='Trash' />
							Delete
						</Button>
					</div>
				</div>
			</CardHeader>
			<CardContent className='flex flex-wrap items-center gap-2 text-sm'>
				<Badge variant='outline'>
					{formatRuleScope(rule.scope, { resourceTypeLabel, resourceLabel, siteLabel })}
				</Badge>
				<span className='text-muted-foreground'>Priority {rule.priority}</span>
				<span>{formatRuleCondition(rule.when)}</span>
				<span>→</span>
				<span className='font-medium'>{formatRuleConsequence(rule.consequence)}</span>
			</CardContent>
		</Card>
	);
}

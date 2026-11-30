import type { RuleConsequence, RuleScope, RuleWhen } from '@booking-core/api-client';
import {
	NUMERIC_FIELD_LABELS,
	NUMERIC_OPERATOR_LABELS,
	parseCondition,
	type RuleConditionClause,
} from './condition';

/** Renders a scope for display. */
export function formatRuleScope(
	scope: RuleScope,
	options: { resourceTypeLabel?: string; resourceLabel?: string; siteLabel?: string } = {},
): string {
	if (scope.resourceId) return `Resource: ${options.resourceLabel ?? scope.resourceId}`;
	if (scope.resourceTypeId)
		return `Resource type: ${options.resourceTypeLabel ?? scope.resourceTypeId}`;
	if (scope.siteId) return `Site: ${options.siteLabel ?? scope.siteId}`;
	return 'Whole tenant';
}

export function formatConditionClause(clause: RuleConditionClause): string {
	switch (clause.kind) {
		case 'group': {
			const groups = clause.groups.join(', ') || '—';
			return clause.mode === 'is'
				? `Member is in group: ${groups}`
				: `Member is not in any of: ${groups}`;
		}
		case 'numeric':
			return `${NUMERIC_FIELD_LABELS[clause.field]} ${NUMERIC_OPERATOR_LABELS[clause.operator]} ${clause.value}`;
		case 'starts':
			return clause.mode === 'within'
				? `Booking starts within ${clause.amount} ${clause.unit}`
				: `Booking starts at least ${clause.amount} ${clause.unit} from now`;
		case 'active_bookings':
			return `Member already has ${clause.maxCount} (the max) active bookings in the next ${clause.windowDays} days`;
		default:
			return 'Unknown condition';
	}
}

/** A human summary of a rule's condition, for display in a list. Always applies when there's nothing to parse. */
export function formatRuleCondition(when: RuleWhen | undefined): string {
	const clauses = parseCondition(when);
	if (clauses.length === 0) return 'Always applies';
	return clauses.map(formatConditionClause).join(' and ');
}

const RULE_CONSEQUENCE_LABELS: Record<RuleConsequence, string> = {
	deny: 'Deny the booking',
	require_approval: 'Require approval',
	require_payment: 'Require payment',
	set_price: 'Set the price',
};

/** What matching this rule does (docs/domain/rules.md). */
export function formatRuleConsequence(consequence: RuleConsequence): string {
	return RULE_CONSEQUENCE_LABELS[consequence];
}

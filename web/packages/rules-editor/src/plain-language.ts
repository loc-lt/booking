import type { RuleConsequence } from '@booking-core/api-client';
import type { GroupClauseMode, RuleConditionClause } from './condition';

/**
 * A mocked stand-in for the real AI moment (docs/demo-plan.md step 6):
 * pattern-matches a handful of known phrasings into a structured rule draft.
 * No model call — fully deterministic, so it works offline and never
 * publishes anything itself (docs/domain/rules.md: "The model never
 * publishes" — a person still reviews the draft, optionally checks its
 * impact, and presses Create rule). Recognises enough of the demo script's
 * own wording ("guests book at most 2 hours", "bookings over 4 hours need
 * approval") to be a credible demo of the idea, not a general NLU system.
 */
export interface ParsedRuleDraft {
	label: string;
	consequence: RuleConsequence;
	conditionClauses: RuleConditionClause[];
	/** Short notes on what was recognised, shown to the admin so they can tell what the draft is based on before publishing it. */
	matchedPhrases: string[];
}

const KNOWN_GROUPS: Record<string, string> = {
	guest: 'guest',
	guests: 'guest',
	staff: 'staff',
	member: 'member',
	members: 'member',
	vip: 'vip',
	vips: 'vip',
};

function findGroups(text: string): string[] {
	const found = new Set<string>();
	for (const [word, canonical] of Object.entries(KNOWN_GROUPS)) {
		if (new RegExp(`\\b${word}\\b`, 'i').test(text)) found.add(canonical);
	}
	return [...found];
}

/** The first duration mentioned, in minutes — sums an hour part and a minute part if both appear (e.g. "1 hour 30 minutes"). */
function findDurationMinutes(text: string): number | undefined {
	const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
	const minuteMatch = text.match(/(\d+)\s*(?:minutes?|mins?)\b/i);
	if (!hourMatch && !minuteMatch) return undefined;
	const hours = hourMatch?.[1] ? Number.parseFloat(hourMatch[1]) : 0;
	const minutes = minuteMatch?.[1] ? Number.parseInt(minuteMatch[1], 10) : 0;
	return Math.round(hours * 60 + minutes);
}

const APPROVAL_PATTERN = /\b(needs?|requires?)\s+approval\b|\bapproval\s+required\b/i;
const ALLOWED_ONLY_PATTERN = /\bonly\b.{0,20}\b(can book|allowed|may book)\b|\ballowed groups?\b/i;
const DENY_PATTERN =
	/\bdeny\b|\bnot allowed\b|\bblock(ed)?\b|\bcan(?:')?t book\b|\bcannot book\b|\bclosed\b/i;
const MAX_DURATION_PATTERN = /\bat most\b|\bmax(?:imum)?\b|\bno more than\b|\bup to\b/i;
const OVER_THRESHOLD_PATTERN = /\bover\b|\bmore than\b|\babove\b|\bgreater than\b/i;

function groupConditionClause(
	groups: string[],
	mode: GroupClauseMode = 'is',
): RuleConditionClause | undefined {
	return groups.length > 0 ? { kind: 'group', mode, groups } : undefined;
}

function durationConditionClause(minutes: number): RuleConditionClause {
	return {
		kind: 'numeric',
		field: 'booking.durationMinutes',
		operator: '>',
		value: String(minutes),
	};
}

/** Parses plain language into a rule draft, or null if nothing recognisable — the admin builds it manually instead. */
export function parsePlainLanguageRule(text: string): ParsedRuleDraft | null {
	const label = text.trim();
	if (!label) return null;

	const groups = findGroups(label);
	const durationMinutes = findDurationMinutes(label);
	const matchedPhrases: string[] = [];

	if (APPROVAL_PATTERN.test(label)) {
		matchedPhrases.push('needs approval');
		const conditionClauses: RuleConditionClause[] = [];
		if (durationMinutes != null && OVER_THRESHOLD_PATTERN.test(label)) {
			matchedPhrases.push(`over ${durationMinutes} minutes`);
			conditionClauses.push(durationConditionClause(durationMinutes));
		} else {
			const groupClause = groupConditionClause(groups);
			if (groupClause) {
				matchedPhrases.push(`applies to "${groups.join(', ')}"`);
				conditionClauses.push(groupClause);
			}
		}
		return { label, consequence: 'require_approval', conditionClauses, matchedPhrases };
	}

	// "Only staff can book" means staff are allowed and everyone else is
	// denied — expressed as "deny if the member is in none of [staff]", since
	// a matching condition on a "deny" rule denies the booking.
	if (ALLOWED_ONLY_PATTERN.test(label) && groups.length > 0) {
		matchedPhrases.push(`only allows: ${groups.join(', ')}`);
		const groupClause = groupConditionClause(groups, 'is_not');
		return {
			label,
			consequence: 'deny',
			conditionClauses: groupClause ? [groupClause] : [],
			matchedPhrases,
		};
	}

	if (DENY_PATTERN.test(label)) {
		matchedPhrases.push('denies the booking');
		const conditionClauses: RuleConditionClause[] = [];
		const groupClause = groupConditionClause(groups);
		if (groupClause) {
			matchedPhrases.push(`applies to "${groups.join(', ')}"`);
			conditionClauses.push(groupClause);
		} else if (durationMinutes != null && OVER_THRESHOLD_PATTERN.test(label)) {
			matchedPhrases.push(`over ${durationMinutes} minutes`);
			conditionClauses.push(durationConditionClause(durationMinutes));
		}
		return { label, consequence: 'deny', conditionClauses, matchedPhrases };
	}

	if (durationMinutes != null && (MAX_DURATION_PATTERN.test(label) || groups.length > 0)) {
		matchedPhrases.push(`a limit of ${durationMinutes} minutes`);
		const conditionClauses: RuleConditionClause[] = [durationConditionClause(durationMinutes)];
		const groupClause = groupConditionClause(groups);
		if (groupClause) {
			matchedPhrases.push(`applies to "${groups.join(', ')}"`);
			conditionClauses.unshift(groupClause);
		}
		return { label, consequence: 'deny', conditionClauses, matchedPhrases };
	}

	return null;
}

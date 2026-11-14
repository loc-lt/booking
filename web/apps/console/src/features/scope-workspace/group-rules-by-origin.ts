import type { Rule } from '@booking-core/api-client';
import type { ScopeNode } from './scope-model';

/** The engine's evaluation order (docs/domain/rules.md), most general first. */
export type RuleOrigin = 'tenant' | 'site' | 'type' | 'resource';

export const RULE_ORIGIN_ORDER: readonly RuleOrigin[] = ['tenant', 'site', 'type', 'resource'];

export interface RuleOriginGroup {
	origin: RuleOrigin;
	label: string;
	rules: readonly Rule[];
}

export function originOf(scope: Rule['scope']): RuleOrigin {
	if (scope.resourceId) return 'resource';
	if (scope.resourceTypeId) return 'type';
	if (scope.siteId) return 'site';
	return 'tenant';
}

/**
 * `GET /rules` filters by exact scope only, so the four-level merge the engine
 * performs (docs/domain/rules.md) is recomputed here over the full list.
 * `siteId` is a parameter because a resource type isn't located at a site;
 * with one site today every site-scoped rule reaches every type.
 */
export function groupRulesByOrigin(
	rules: readonly Rule[],
	node: ScopeNode,
	siteId: string,
): RuleOriginGroup[] {
	const typeId = node.kind === 'site' ? undefined : node.resourceType.id;
	const resourceId = node.kind === 'resource' ? node.resource.id : undefined;

	const buckets = new Map<RuleOrigin, Rule[]>(RULE_ORIGIN_ORDER.map((origin) => [origin, []]));
	for (const rule of rules) {
		const origin = originOf(rule.scope);
		const applies =
			origin === 'tenant' ||
			(origin === 'site' && rule.scope.siteId === siteId) ||
			(origin === 'type' && rule.scope.resourceTypeId === typeId) ||
			(origin === 'resource' && rule.scope.resourceId === resourceId);
		if (applies) buckets.get(origin)?.push(rule);
	}

	const groups: RuleOriginGroup[] = [];
	for (const origin of RULE_ORIGIN_ORDER) {
		const bucket = buckets.get(origin) ?? [];
		if (bucket.length === 0) continue;
		bucket.sort((a, b) => b.priority - a.priority || a.label.localeCompare(b.label));
		groups.push({ origin, label: originGroupLabel(origin, node), rules: bucket });
	}
	return groups;
}

function originGroupLabel(origin: RuleOrigin, node: ScopeNode): string {
	switch (origin) {
		case 'tenant':
			return 'Tenant-wide';
		case 'site':
			return 'This site';
		case 'type':
			return node.kind === 'resource'
				? `From its type: ${node.resourceType.label}`
				: 'This resource type';
		case 'resource':
			return 'This resource';
	}
}

export function countEnabledRules(groups: readonly RuleOriginGroup[]): number {
	let count = 0;
	for (const group of groups) {
		for (const rule of group.rules) {
			if (rule.enabled) count += 1;
		}
	}
	return count;
}

import type { AvailabilityException } from '@booking-core/api-client';
import type { ScopeNode } from './scope-model';

export function blackoutsForNode(
	exceptions: readonly AvailabilityException[],
	node: ScopeNode,
	now: Date,
): readonly AvailabilityException[] {
	// An availability exception never scopes to a resource type.
	if (node.kind === 'type') return [];
	return exceptions
		.filter((exception) => {
			if (exception.kind !== 'block' || Date.parse(exception.end) < now.getTime()) return false;
			return node.kind === 'site'
				? exception.siteId === node.site.id || exception.resourceId !== undefined
				: exception.siteId === node.resource.siteId || exception.resourceId === node.resource.id;
		})
		.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function blackoutScopeLabel(exception: AvailabilityException): 'Site' | 'Resource' {
	return exception.siteId ? 'Site' : 'Resource';
}

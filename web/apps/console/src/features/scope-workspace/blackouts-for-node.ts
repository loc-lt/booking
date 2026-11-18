import type { AvailabilityException } from '@booking-core/api-client';
import type { ScopeIndex, ScopeNode } from './scope-model';

export function blackoutsForNode(
	exceptions: readonly AvailabilityException[],
	node: ScopeNode,
	index: ScopeIndex,
	now: Date,
): readonly AvailabilityException[] {
	return exceptions
		.filter((exception) => {
			if (exception.kind !== 'block' || Date.parse(exception.end) < now.getTime()) return false;
			if (exception.resourceId) {
				const scopedResource = index.resourcesById.get(exception.resourceId);
				if (!scopedResource) return false;
				if (node.kind === 'site') return true;
				if (node.kind === 'type') return scopedResource.resourceTypeId === node.resourceType.id;
				return exception.resourceId === node.resource.id;
			}
			if (exception.siteId !== index.site.id) return false;
			if (!exception.resourceTypeId || node.kind === 'site') return true;
			return exception.resourceTypeId === node.resourceType.id;
		})
		.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function blackoutScopeLabel(
	exception: AvailabilityException,
): 'Site' | 'Resource type' | 'Resource' {
	if (exception.resourceId) return 'Resource';
	return exception.resourceTypeId ? 'Resource type' : 'Site';
}

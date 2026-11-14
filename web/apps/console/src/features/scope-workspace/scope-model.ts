import type { Resource, ResourceType, RuleScope, Site } from '@booking-core/api-client';

/**
 * Ids only, never entities, so a background refetch can't leave stale copies
 * in page state. A resource ref carries its type id so a deleted resource can
 * degrade to its type.
 */
export type ScopeNodeRef =
	| { kind: 'site' }
	| { kind: 'type'; resourceTypeId: string }
	| { kind: 'resource'; resourceId: string; resourceTypeId: string };

export const SITE_NODE: ScopeNodeRef = { kind: 'site' };

export type ScopeNode =
	| { kind: 'site'; site: Site }
	| { kind: 'type'; resourceType: ResourceType }
	| { kind: 'resource'; resource: Resource; resourceType: ResourceType };

export interface ScopeIndex {
	site: Site;
	resourceTypes: readonly ResourceType[];
	resourceTypesById: ReadonlyMap<string, ResourceType>;
	resourcesById: ReadonlyMap<string, Resource>;
	resourcesByTypeId: ReadonlyMap<string, readonly Resource[]>;
	totalResourceCount: number;
}

export function buildScopeIndex(input: {
	site: Site;
	resourceTypes: readonly ResourceType[];
	resources: readonly Resource[];
}): ScopeIndex {
	const resourceTypes = [...input.resourceTypes].sort((a, b) => a.label.localeCompare(b.label));
	const resourceTypesById = new Map(resourceTypes.map((type) => [type.id, type]));
	const resourcesByTypeId = new Map<string, Resource[]>(resourceTypes.map((type) => [type.id, []]));
	const resourcesById = new Map<string, Resource>();
	let totalResourceCount = 0;
	for (const resource of input.resources) {
		// A resource of an unknown type has no place to hang in the tree, and the
		// backend can't produce one — dropped rather than guarded for downstream.
		const bucket = resourcesByTypeId.get(resource.resourceTypeId);
		if (!bucket) continue;
		bucket.push(resource);
		resourcesById.set(resource.id, resource);
		totalResourceCount += 1;
	}
	for (const bucket of resourcesByTypeId.values()) {
		bucket.sort((a, b) => a.label.localeCompare(b.label));
	}
	return {
		site: input.site,
		resourceTypes,
		resourceTypesById,
		resourcesById,
		resourcesByTypeId,
		totalResourceCount,
	};
}

export function resolveScopeNode(ref: ScopeNodeRef, index: ScopeIndex): ScopeNode {
	switch (ref.kind) {
		case 'site':
			return { kind: 'site', site: index.site };
		case 'type': {
			const resourceType = index.resourceTypesById.get(ref.resourceTypeId);
			return resourceType ? { kind: 'type', resourceType } : { kind: 'site', site: index.site };
		}
		case 'resource': {
			const resource = index.resourcesById.get(ref.resourceId);
			const resourceType = index.resourceTypesById.get(ref.resourceTypeId);
			if (resource && resourceType) return { kind: 'resource', resource, resourceType };
			if (resourceType) return { kind: 'type', resourceType };
			return { kind: 'site', site: index.site };
		}
	}
}

export function sameNodeRef(a: ScopeNodeRef, b: ScopeNodeRef): boolean {
	if (a.kind !== b.kind) return false;
	if (a.kind === 'type' && b.kind === 'type') return a.resourceTypeId === b.resourceTypeId;
	if (a.kind === 'resource' && b.kind === 'resource') return a.resourceId === b.resourceId;
	return true;
}

export interface ScopeTreeGroup {
	resourceType: ResourceType;
	resources: readonly Resource[];
	/** Ignores the search query, so the badge never shrinks while searching. */
	totalCount: number;
}

export function filterScopeTree(index: ScopeIndex, query: string): ScopeTreeGroup[] {
	const needle = query.trim().toLowerCase();
	const groups: ScopeTreeGroup[] = [];
	for (const resourceType of index.resourceTypes) {
		const resources = index.resourcesByTypeId.get(resourceType.id) ?? [];
		if (
			needle === '' ||
			resourceType.label.toLowerCase().includes(needle) ||
			resourceType.key.toLowerCase().includes(needle)
		) {
			groups.push({ resourceType, resources, totalCount: resources.length });
			continue;
		}
		const matches = resources.filter((resource) => resource.label.toLowerCase().includes(needle));
		if (matches.length > 0) {
			groups.push({ resourceType, resources: matches, totalCount: resources.length });
		}
	}
	return groups;
}

export function scopeOf(node: ScopeNode): RuleScope {
	switch (node.kind) {
		case 'site':
			return { siteId: node.site.id };
		case 'type':
			return { resourceTypeId: node.resourceType.id };
		case 'resource':
			return { resourceId: node.resource.id };
	}
}

export function referenceOptionsFrom(
	index: ScopeIndex,
): Record<string, { value: string; label: string }[]> {
	const options: Record<string, { value: string; label: string }[]> = {};
	for (const [typeId, resources] of index.resourcesByTypeId) {
		options[typeId] = resources.map((resource) => ({
			value: resource.id,
			label: resource.label,
		}));
	}
	return options;
}

export interface ScopeNodeDescription {
	title: string;
	subtitle: string;
	appliesTo: string;
}

export function describeScopeNode(node: ScopeNode): ScopeNodeDescription {
	switch (node.kind) {
		case 'site':
			return {
				title: node.site.label,
				subtitle: `Whole site · ${node.site.timezone}`,
				appliesTo: `${node.site.label} (whole site)`,
			};
		case 'type':
			return {
				title: node.resourceType.label,
				subtitle: node.resourceType.key,
				appliesTo: `every ${node.resourceType.label}`,
			};
		case 'resource':
			return {
				title: node.resource.label,
				subtitle: node.resourceType.label,
				appliesTo: `only ${node.resource.label}`,
			};
	}
}

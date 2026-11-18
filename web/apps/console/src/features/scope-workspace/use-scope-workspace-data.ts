import {
	type AvailabilityException,
	getListAvailabilityExceptionsQueryKey,
	getListAvailabilityExceptionsQueryOptions,
	getListResourcesQueryKey,
	getListResourcesQueryOptions,
	getListResourceTypesQueryKey,
	getListResourceTypesQueryOptions,
	getListRulesQueryKey,
	getListRulesQueryOptions,
	type Rule,
	useGetSite,
} from '@booking-core/api-client';
import { useMemo } from 'react';
import { buildScopeIndex, type ScopeIndex } from './scope-model';
import { errorCodeOf, type Feed, PAGE_LIMIT, useAllPages } from './use-all-pages';

/**
 * Site, types and resources are structural — without them there is no tree or
 * detail pane — so their failures fail the whole screen. Rules and blackouts
 * fail only their own cards: losing them must not take down a page an admin
 * is using to add a resource.
 */
export type ScopeWorkspaceData =
	| { status: 'loading' }
	| { status: 'error'; code: string }
	| {
			status: 'ready';
			index: ScopeIndex;
			rules: Feed<Rule>;
			blackouts: Feed<AvailabilityException>;
	  };

export function useScopeWorkspaceData(siteId: string): ScopeWorkspaceData {
	const siteQuery = useGetSite(siteId);
	const types = useAllPages((cursor) =>
		getListResourceTypesQueryOptions({ limit: PAGE_LIMIT, cursor }),
	);
	const resources = useAllPages((cursor) =>
		getListResourcesQueryOptions({ siteId, limit: PAGE_LIMIT, cursor }),
	);
	// Rules are fetched unfiltered deliberately: /rules has no "include
	// inherited" filter and a node needs up to four scope levels merged, so one
	// full list per page load beats four filtered calls per click.
	const rules = useAllPages((cursor) => getListRulesQueryOptions({ limit: PAGE_LIMIT, cursor }));
	const blackouts = useAllPages((cursor) =>
		getListAvailabilityExceptionsQueryOptions({ limit: PAGE_LIMIT, cursor }),
	);

	const site = siteQuery.data;
	const index = useMemo(
		() =>
			site
				? buildScopeIndex({ site, resourceTypes: types.items, resources: resources.items })
				: undefined,
		[site, types.items, resources.items],
	);

	const structuralErrorCode =
		(siteQuery.error ? errorCodeOf(siteQuery.error) : undefined) ??
		types.errorCode ??
		resources.errorCode;
	if (structuralErrorCode) return { status: 'error', code: structuralErrorCode };
	if (!index || types.isPending || resources.isPending) return { status: 'loading' };
	return { status: 'ready', index, rules, blackouts };
}

export const SCOPE_WORKSPACE_KEYS = {
	resourceTypes: getListResourceTypesQueryKey(),
	resources: getListResourcesQueryKey(),
	rules: getListRulesQueryKey(),
	blackouts: getListAvailabilityExceptionsQueryKey(),
} as const;

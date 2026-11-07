import type { RuleScope } from '@booking-core/api-client';
import {
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useState } from 'react';

export interface ResourceTypeOption {
	value: string;
	label: string;
}

export interface ResourceOption {
	value: string;
	label: string;
	resourceTypeId: string;
}

export interface SiteOption {
	value: string;
	label: string;
}

type ScopeKind = 'tenant' | 'site' | 'resourceType' | 'resource';

const KIND_LABELS: Record<ScopeKind, string> = {
	tenant: 'Whole tenant',
	site: 'Site',
	resourceType: 'Resource type',
	resource: 'Specific resource',
};

export function kindOf(scope: RuleScope): ScopeKind {
	if (scope.resourceId) return 'resource';
	if (scope.resourceTypeId) return 'resourceType';
	if (scope.siteId) return 'site';
	return 'tenant';
}

/**
 * Scopes a rule to the whole tenant, one site, one resource type or one
 * specific resource — the pipeline evaluates every scope above the
 * booking's, most general first, and ties go to the more specific one
 * (docs/domain/rules.md). Site and resource options are supplied by the app
 * (sites aren't a built-out concept here yet, so a console with only one
 * demo site just passes a single-entry list).
 */
export function RuleScopeFields({
	value,
	onChange,
	resourceTypeOptions,
	resourceOptions = [],
	siteOptions = [],
	idPrefix,
}: {
	value: RuleScope;
	onChange: (next: RuleScope) => void;
	resourceTypeOptions: ResourceTypeOption[];
	resourceOptions?: ResourceOption[];
	siteOptions?: SiteOption[];
	idPrefix: string;
}) {
	const kind = kindOf(value);
	// Which resource type the "specific resource" picker's second dropdown is
	// filtered to — not part of the scope itself (only the chosen resourceId
	// is), so it's tracked locally rather than derived from `value` alone.
	const [resourcePickerTypeId, setResourcePickerTypeId] = useState<string>(() => {
		const current = resourceOptions.find((r) => r.value === value.resourceId);
		return current?.resourceTypeId ?? resourceTypeOptions[0]?.value ?? '';
	});

	const kindItems: { value: ScopeKind; label: string }[] = [
		{ value: 'tenant', label: KIND_LABELS.tenant },
		...(siteOptions.length > 0 ? [{ value: 'site' as const, label: KIND_LABELS.site }] : []),
		...(resourceTypeOptions.length > 0
			? [{ value: 'resourceType' as const, label: KIND_LABELS.resourceType }]
			: []),
		...(resourceOptions.length > 0
			? [{ value: 'resource' as const, label: KIND_LABELS.resource }]
			: []),
	];

	function handleKindChange(next: ScopeKind | null) {
		switch (next) {
			case 'site':
				onChange({ siteId: siteOptions[0]?.value });
				return;
			case 'resourceType':
				onChange({ resourceTypeId: resourceTypeOptions[0]?.value });
				return;
			case 'resource': {
				const typeId = resourcePickerTypeId || resourceTypeOptions[0]?.value || '';
				setResourcePickerTypeId(typeId);
				const firstResource = resourceOptions.find((r) => r.resourceTypeId === typeId);
				onChange(firstResource ? { resourceId: firstResource.value } : {});
				return;
			}
			default:
				onChange({});
		}
	}

	const resourcesForPickerType = resourceOptions.filter(
		(r) => r.resourceTypeId === resourcePickerTypeId,
	);

	return (
		<div className='grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-4'>
			<div className='min-w-0 space-y-1'>
				<Label htmlFor={`${idPrefix}-scope-kind`}>Applies to</Label>
				<Select items={kindItems} value={kind} onValueChange={handleKindChange}>
					<SelectTrigger className='w-full' id={`${idPrefix}-scope-kind`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{kindItems.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{kind === 'site' && siteOptions.length > 1 && (
				<div className='min-w-0 space-y-1'>
					<Label htmlFor={`${idPrefix}-scope-site`}>Site</Label>
					<Select
						items={siteOptions}
						value={value.siteId ?? siteOptions[0]?.value}
						onValueChange={(next) => next && onChange({ siteId: next })}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-scope-site`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{siteOptions.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			)}

			{kind === 'resourceType' && (
				<div className='min-w-0 space-y-1'>
					<Label htmlFor={`${idPrefix}-scope-type`}>Resource type</Label>
					<Select
						items={resourceTypeOptions}
						value={value.resourceTypeId ?? resourceTypeOptions[0]?.value}
						onValueChange={(next) => next && onChange({ resourceTypeId: next })}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-scope-type`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{resourceTypeOptions.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			)}

			{kind === 'resource' && (
				<>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-scope-resource-type`}>Resource type</Label>
						<Select
							items={resourceTypeOptions}
							value={resourcePickerTypeId}
							onValueChange={(next) => {
								if (!next) return;
								setResourcePickerTypeId(next);
								const firstResource = resourceOptions.find((r) => r.resourceTypeId === next);
								onChange(firstResource ? { resourceId: firstResource.value } : {});
							}}
						>
							<SelectTrigger className='w-full' id={`${idPrefix}-scope-resource-type`}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{resourceTypeOptions.map((item) => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-scope-resource`}>Resource</Label>
						<Select
							items={resourcesForPickerType}
							value={value.resourceId ?? resourcesForPickerType[0]?.value}
							onValueChange={(next) => next && onChange({ resourceId: next })}
						>
							<SelectTrigger className='w-full' id={`${idPrefix}-scope-resource`}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{resourcesForPickerType.map((item) => (
									<SelectItem key={item.value} value={item.value}>
										{item.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</>
			)}
		</div>
	);
}

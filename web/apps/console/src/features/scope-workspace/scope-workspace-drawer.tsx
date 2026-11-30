import type { Resource, ResourceType } from '@booking-core/api-client';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@booking-core/ui';
import { useEffect } from 'react';
import { CreateResourceForm } from './create-resource-form';
import { CreateResourceTypeForm } from './create-resource-type-form';
import { EditPoliciesForm } from './edit-policies-form';
import { EditResourceForm } from './edit-resource-form';
import { EditResourceTypeForm } from './edit-resource-type-form';
import {
	describeScopeNode,
	resolveScopeNode,
	type ScopeIndex,
	type ScopeNode,
	type ScopeNodeRef,
} from './scope-model';
import { ScopedRuleForm } from './scoped-rule-form';

/**
 * Resolve ids against the live index. Detail editors snapshot the entity and
 * version tokens when opened, so background updates cannot authorize a stale draft.
 */
export type DrawerState =
	| { kind: 'edit-resource'; resourceId: string }
	| { kind: 'edit-resource-type'; resourceTypeId: string }
	| { kind: 'create-resource-type' }
	| { kind: 'create-resource'; resourceTypeId: string }
	| { kind: 'edit-policies'; resourceTypeId: string }
	| { kind: 'create-rule'; nodeRef: ScopeNodeRef };

type ResolvedDrawer =
	| { kind: 'edit-resource'; resource: Resource; resourceType: ResourceType }
	| { kind: 'edit-resource-type'; resourceType: ResourceType }
	| { kind: 'create-resource-type' }
	| { kind: 'create-resource'; resourceType: ResourceType }
	| { kind: 'edit-policies'; resourceType: ResourceType }
	| { kind: 'create-rule'; node: ScopeNode };

/**
 * `undefined` when the referenced entity is gone. A create-rule ref that no
 * longer resolves to its own kind counts as gone too: silently degrading to
 * the parent would lock the rule to a scope the admin never picked.
 */
function resolveDrawer(
	state: DrawerState | undefined,
	index: ScopeIndex,
): ResolvedDrawer | undefined {
	if (!state) return undefined;
	switch (state.kind) {
		case 'edit-resource': {
			const resource = index.resourcesById.get(state.resourceId);
			const resourceType = resource && index.resourceTypesById.get(resource.resourceTypeId);
			return resource && resourceType
				? { kind: 'edit-resource', resource, resourceType }
				: undefined;
		}
		case 'create-resource-type':
			return state;
		case 'create-resource':
		case 'edit-resource-type':
		case 'edit-policies': {
			const resourceType = index.resourceTypesById.get(state.resourceTypeId);
			return resourceType ? { kind: state.kind, resourceType } : undefined;
		}
		case 'create-rule': {
			const node = resolveScopeNode(state.nodeRef, index);
			return node.kind === state.nodeRef.kind ? { kind: 'create-rule', node } : undefined;
		}
	}
}

/**
 * Deliberately excludes the entity's `version`, so a background refetch
 * doesn't remount the form and wipe what the admin has typed.
 */
function drawerKey(drawer: ResolvedDrawer): string {
	switch (drawer.kind) {
		case 'edit-resource':
			return `edit-resource:${drawer.resource.id}`;
		case 'create-resource-type':
			return drawer.kind;
		case 'create-resource':
		case 'edit-resource-type':
		case 'edit-policies':
			return `${drawer.kind}:${drawer.resourceType.id}`;
		case 'create-rule': {
			const node = drawer.node;
			const id =
				node.kind === 'site'
					? node.site.id
					: node.kind === 'type'
						? node.resourceType.id
						: node.resource.id;
			return `create-rule:${node.kind}:${id}`;
		}
	}
}

function drawerHeading(drawer: ResolvedDrawer): { title: string; description: string } {
	switch (drawer.kind) {
		case 'edit-resource':
			return {
				title: 'Edit resource',
				description: 'Update its name, site, capacity and custom field values.',
			};
		case 'edit-resource-type':
			return {
				title: 'Edit resource type',
				description: 'Update its name and custom field definitions.',
			};
		case 'create-resource-type':
			return {
				title: 'New resource type',
				description: 'Enter a name; the key is generated automatically.',
			};
		case 'create-resource':
			return {
				title: 'Add resource',
				description: `A new ${drawer.resourceType.label} at this site.`,
			};
		case 'edit-policies':
			return { title: 'Edit booking policies', description: drawer.resourceType.label };
		case 'create-rule':
			return {
				title: 'New rule',
				description: `Applies to ${describeScopeNode(drawer.node).appliesTo}.`,
			};
	}
}

export function ScopeWorkspaceDrawer({
	state,
	index,
	onClose,
	onSelect,
}: {
	state: DrawerState | undefined;
	index: ScopeIndex;
	onClose: () => void;
	/** Selects a node after a create, without firing selection analytics. */
	onSelect: (ref: ScopeNodeRef) => void;
}) {
	const drawer = resolveDrawer(state, index);

	const isGhost = state !== undefined && drawer === undefined;
	useEffect(() => {
		if (isGhost) onClose();
	}, [isGhost, onClose]);

	return (
		<Sheet onOpenChange={(open) => !open && onClose()} open={Boolean(drawer)}>
			<SheetContent className='data-[side=right]:sm:max-w-xl' side='right'>
				{drawer && (
					<>
						<SheetHeader>
							<SheetTitle>{drawerHeading(drawer).title}</SheetTitle>
							<SheetDescription>{drawerHeading(drawer).description}</SheetDescription>
						</SheetHeader>
						<div className='min-h-0 flex-1 overflow-y-auto px-4 pb-4' key={drawerKey(drawer)}>
							{drawer.kind === 'edit-resource' && (
								<EditResourceForm
									resource={drawer.resource}
									resourceType={drawer.resourceType}
									index={index}
									onSaved={onClose}
								/>
							)}
							{drawer.kind === 'edit-resource-type' && (
								<EditResourceTypeForm
									resourceType={drawer.resourceType}
									index={index}
									onSaved={onClose}
								/>
							)}
							{drawer.kind === 'create-resource-type' && (
								<CreateResourceTypeForm
									onCreated={(resourceTypeId) => {
										onSelect({ kind: 'type', resourceTypeId });
										onClose();
									}}
								/>
							)}
							{drawer.kind === 'create-resource' && (
								<CreateResourceForm
									index={index}
									onCreated={onClose}
									resourceType={drawer.resourceType}
								/>
							)}
							{drawer.kind === 'edit-policies' && (
								<EditPoliciesForm onSaved={onClose} resourceType={drawer.resourceType} />
							)}
							{drawer.kind === 'create-rule' && (
								<ScopedRuleForm index={index} node={drawer.node} onCreated={onClose} />
							)}
						</div>
					</>
				)}
			</SheetContent>
		</Sheet>
	);
}

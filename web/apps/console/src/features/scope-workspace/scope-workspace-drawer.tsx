import type { ResourceType } from '@booking-core/api-client';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@booking-core/ui';
import { useEffect } from 'react';
import { CreateResourceForm } from './create-resource-form';
import { CreateResourceTypeForm } from './create-resource-type-form';
import { EditPoliciesForm } from './edit-policies-form';
import {
	describeScopeNode,
	resolveScopeNode,
	type ScopeIndex,
	type ScopeNode,
	type ScopeNodeRef,
} from './scope-model';
import { ScopedRuleForm } from './scoped-rule-form';

/**
 * Ids, never entities — the host resolves the live entity from the index on
 * every render, so a form's `baseVersion` can't go stale while the drawer sits
 * open across a background refetch.
 */
export type DrawerState =
	| { kind: 'create-resource-type' }
	| { kind: 'create-resource'; resourceTypeId: string }
	| { kind: 'edit-policies'; resourceTypeId: string }
	| { kind: 'create-rule'; nodeRef: ScopeNodeRef };

type ResolvedDrawer =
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
		case 'create-resource-type':
			return state;
		case 'create-resource':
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
		case 'create-resource-type':
			return drawer.kind;
		case 'create-resource':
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
		case 'create-resource-type':
			return {
				title: 'New resource type',
				description: 'Label and key are required; everything else has sensible defaults.',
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

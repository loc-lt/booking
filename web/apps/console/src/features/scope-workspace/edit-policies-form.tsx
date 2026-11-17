import { ApiError, type ResourceType, useUpdateResourceType } from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { Button, Icon } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CollapsibleSection } from '../../components/collapsible-section';
import { AvailabilityConfigFields } from './availability-config-fields';
import { availabilitySummary, flowSummary } from './config-summaries';
import { FlowConfigFields } from './flow-config-fields';
import { SCOPE_WORKSPACE_KEYS } from './use-scope-workspace-data';

/**
 * `baseVersion` is read from the live `resourceType` prop inside the submit
 * handler — never seeded into state, where a background refetch would leave a
 * snapshot that produces a spurious STALE_VERSION.
 */
export function EditPoliciesForm({
	resourceType,
	onSaved,
}: {
	resourceType: ResourceType;
	onSaved: () => void;
}) {
	const queryClient = useQueryClient();
	const [availabilityConfig, setAvailabilityConfig] = useState(resourceType.availabilityConfig);
	const [flowConfig, setFlowConfig] = useState(resourceType.flowConfig);
	const updateResourceType = useUpdateResourceType();

	function handleSave() {
		updateResourceType.mutate(
			{
				resourceTypeId: resourceType.id,
				data: { baseVersion: resourceType.version, availabilityConfig, flowConfig },
			},
			{
				onSuccess: () => {
					trackEvent('resource_type_flow_config_updated', {
						resourceTypeId: resourceType.id,
						confirmation: flowConfig.confirmation,
					});
					queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resourceTypes });
					onSaved();
				},
				onError: (error) => {
					// On a version conflict, refetch so the pane behind the drawer
					// already shows the other person's change; the drawer stays open so
					// the admin keeps what they typed.
					if (error instanceof ApiError && error.code === 'STALE_VERSION') {
						queryClient.invalidateQueries({ queryKey: SCOPE_WORKSPACE_KEYS.resourceTypes });
					}
				},
			},
		);
	}

	return (
		<div className='flex flex-col gap-3'>
			<CollapsibleSection
				defaultOpen
				summary={availabilitySummary(availabilityConfig)}
				title='Availability'
			>
				<AvailabilityConfigFields
					idPrefix={`edit-policies-${resourceType.id}`}
					onChange={setAvailabilityConfig}
					value={availabilityConfig}
				/>
			</CollapsibleSection>

			<CollapsibleSection summary={flowSummary(flowConfig)} title='Flow config'>
				<FlowConfigFields
					idPrefix={`edit-policies-${resourceType.id}`}
					onChange={setFlowConfig}
					value={flowConfig}
				/>
			</CollapsibleSection>

			{updateResourceType.error && (
				<p className='text-destructive text-sm'>
					{updateResourceType.error instanceof ApiError &&
					updateResourceType.error.code === 'STALE_VERSION'
						? 'Someone else changed this resource type — reload to see their change.'
						: `Couldn't save the flow config (${
								updateResourceType.error instanceof ApiError
									? updateResourceType.error.code
									: 'UNKNOWN_ERROR'
							}).`}
				</p>
			)}

			<Button disabled={updateResourceType.isPending} onClick={handleSave} type='button'>
				<Icon isLoading={updateResourceType.isPending} name='Check' />
				{updateResourceType.isPending ? 'Saving…' : 'Save'}
			</Button>
		</div>
	);
}

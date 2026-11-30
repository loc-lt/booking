import type { AppliedConfig, PaymentPolicy } from '@booking-core/api-client';
import { Card } from '@booking-core/ui';
import { CollapsibleSection } from '../../components/collapsible-section';
import { formatMinutes } from './durations';

function checkInLine(checkIn: AppliedConfig['checkIn']): string {
	if (!checkIn.required) return 'Not required';
	const staffOnly = checkIn.selfCheckInAllowed === false ? ' · staff only' : '';
	return `Opens ${formatMinutes(checkIn.opensMinutesBefore)} before start · no-show after ${formatMinutes(checkIn.noShowAfterMinutes)}${staffOnly}`;
}

function paymentLine(payment: PaymentPolicy | undefined): string {
	if (!payment || payment.mode === 'none') return 'None';
	const mode = {
		upfront: 'Paid upfront',
		confirm: 'Paid to confirm',
		complete: 'Paid on completion',
		credits: 'Paid from credits',
	}[payment.mode];
	const hold = payment.holdMinutes
		? ` · unpaid hold kept ${formatMinutes(payment.holdMinutes)}`
		: '';
	return `${mode}${hold}`;
}

/** The policy snapshot the booking was made under (`appliedConfig`) — later settings changes never affect it. */
export function BookingPolicies({ config }: { config: AppliedConfig }) {
	const rows: [string, string][] = [
		['Confirmation', config.confirmation === 'approval' ? 'Requires approval' : 'Instant'],
		['Check-in', checkInLine(config.checkIn)],
		[
			'Cancellation',
			config.cancellation.allowedUntilMinutesBefore > 0
				? `Allowed until ${formatMinutes(config.cancellation.allowedUntilMinutesBefore)} before start`
				: 'Allowed until start',
		],
		['Payment', paymentLine(config.payment)],
	];

	return (
		<Card>
			<CollapsibleSection
				bare
				summary={config.confirmation === 'approval' ? 'Approval required' : 'Instant confirmation'}
				title='Policies'
			>
				<dl className='flex flex-col gap-3 text-sm'>
					{rows.map(([label, value]) => (
						<div className='flex flex-col gap-1' key={label}>
							<dt className='text-muted-foreground text-xs'>{label}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
			</CollapsibleSection>
		</Card>
	);
}

import type { RuleImpactRequest, RuleImpactResult } from '@booking-core/api-client';
import { Button, DateTimePicker, Icon, Label, Modal } from '@booking-core/ui';
import { useState } from 'react';

function pad(value: number): string {
	return String(value).padStart(2, '0');
}

/** Formats a `Date` as `DateTimePicker`'s `"YYYY-MM-DD HH:mm:ss"` value shape. */
function formatPickerValue(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

export function toIsoString(pickerValue: string): string | undefined {
	const date = new Date(pickerValue.replace(' ', 'T'));
	return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/**
 * Checks one rule (as drafted, not yet saved) against the tenant's real
 * bookings in an admin-chosen time range, and reports how many of them the
 * rule's condition matches — the same evaluator a real booking runs through,
 * so this can never disagree with what publishing it would actually do
 * (docs/domain/rules.md's "impact analysis before publishing"). Purely
 * informational: checking impact never changes a booking.
 */
export function RuleImpactPanel({
	draft,
	onCheckImpact,
	idPrefix,
}: {
	draft: Pick<RuleImpactRequest, 'scope' | 'consequence' | 'when'>;
	onCheckImpact: (request: RuleImpactRequest) => Promise<RuleImpactResult>;
	idPrefix: string;
}) {
	const [open, setOpen] = useState(false);
	const [from, setFrom] = useState(() => formatPickerValue(new Date()));
	const [to, setTo] = useState(() =>
		formatPickerValue(new Date(Date.now() + 7 * 24 * 60 * 60_000)),
	);
	const [result, setResult] = useState<RuleImpactResult>();
	const [isPending, setIsPending] = useState(false);
	const [error, setError] = useState<string>();

	function handleOpenChange(next: boolean) {
		setOpen(next);
		if (!next) {
			setResult(undefined);
			setError(undefined);
		}
	}

	async function handleCheckImpact() {
		const fromIso = toIsoString(from);
		const toIso = toIsoString(to);
		if (!fromIso || !toIso) {
			setError('Pick a valid start and end date.');
			return;
		}
		setResult(undefined);
		setError(undefined);
		setIsPending(true);
		try {
			const next = await onCheckImpact({ ...draft, from: fromIso, to: toIso });
			setResult(next);
		} catch {
			setError("Couldn't check this rule's impact.");
		} finally {
			setIsPending(false);
		}
	}

	return (
		<Modal
			description="See how many real bookings in a time range this rule's condition would match, without publishing it."
			onOpenChange={handleOpenChange}
			open={open}
			title="Test this rule's impact"
			trigger={
				<Button size='sm' type='button' variant='outline'>
					<Icon name='Gauge' />
					Test impact
				</Button>
			}
		>
			<div className='flex flex-col gap-3'>
				<div className='grid grid-cols-2 gap-4'>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-impact-from`}>From</Label>
						<DateTimePicker
							clearLabel='Clear'
							id={`${idPrefix}-impact-from`}
							onValueChange={setFrom}
							placeholder='Pick a start date and time'
							submitLabel='Apply'
							value={from}
						/>
					</div>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-impact-to`}>To</Label>
						<DateTimePicker
							clearLabel='Clear'
							id={`${idPrefix}-impact-to`}
							onValueChange={setTo}
							placeholder='Pick an end date and time'
							submitLabel='Apply'
							value={to}
						/>
					</div>
				</div>

				<Button
					className='self-start'
					disabled={isPending}
					onClick={handleCheckImpact}
					size='sm'
					type='button'
				>
					<Icon isLoading={isPending} name='Play' />
					Check impact
				</Button>

				{error && <p className='text-destructive text-sm'>{error}</p>}

				{result && (
					<p className='text-sm'>
						{result.affectedCount} of {result.bookingsInRange} booking
						{result.bookingsInRange === 1 ? '' : 's'} in this range{' '}
						{result.decision === 'require_approval'
							? 'would newly require approval.'
							: result.decision === 'require_payment'
								? 'would newly require payment.'
								: 'would be rejected.'}
					</p>
				)}
			</div>
		</Modal>
	);
}

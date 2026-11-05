import type { PreviewRuleRequest, RuleEvalResult } from '@booking-core/api-client';
import { Button, ClearableInput, Icon, Label } from '@booking-core/ui';
import { useState } from 'react';

/**
 * Tries one rule (as drafted, not yet saved) against a sample booking and
 * shows the decision it would make — the same evaluator a real booking runs
 * through, so this can never disagree with what publishing it would actually
 * do (docs/domain/rules.md).
 */
export function RulePreviewPanel({
	draft,
	onPreview,
	idPrefix,
}: {
	draft: Pick<PreviewRuleRequest, 'consequence' | 'when'>;
	onPreview: (request: PreviewRuleRequest) => Promise<RuleEvalResult>;
	idPrefix: string;
}) {
	const [userGroups, setUserGroups] = useState('guest');
	const [durationMinutes, setDurationMinutes] = useState('180');
	const [startsInMinutes, setStartsInMinutes] = useState('1440');
	const [activeBookingsForMember, setActiveBookingsForMember] = useState('0');
	const [result, setResult] = useState<RuleEvalResult>();
	const [isPending, setIsPending] = useState(false);
	const [previewError, setPreviewError] = useState<string>();

	async function handlePreview() {
		setIsPending(true);
		setPreviewError(undefined);
		try {
			const next = await onPreview({
				...draft,
				context: {
					userGroups: userGroups
						.split(',')
						.map((group) => group.trim())
						.filter(Boolean),
					durationMinutes: Number(durationMinutes) || 0,
					startsInMinutes: Number(startsInMinutes) || 0,
					activeBookingsForMember: Number(activeBookingsForMember) || 0,
				},
			});
			setResult(next);
		} catch {
			setPreviewError('UNKNOWN_ERROR');
		} finally {
			setIsPending(false);
		}
	}

	return (
		<div className='flex flex-col gap-3 rounded-md border p-3'>
			<p className='text-sm font-medium'>Preview against a sample booking</p>
			<div className='flex flex-wrap gap-3'>
				<div className='w-40 space-y-1'>
					<Label htmlFor={`${idPrefix}-preview-groups`}>Member's groups</Label>
					<ClearableInput
						id={`${idPrefix}-preview-groups`}
						clearLabel='Clear'
						onChange={(e) => setUserGroups(e.target.value)}
						onClear={() => setUserGroups('')}
						placeholder='guest'
						value={userGroups}
					/>
				</div>
				<div className='w-36 space-y-1'>
					<Label htmlFor={`${idPrefix}-preview-duration`}>Duration (minutes)</Label>
					<ClearableInput
						id={`${idPrefix}-preview-duration`}
						clearLabel='Clear'
						onChange={(e) => setDurationMinutes(e.target.value)}
						onClear={() => setDurationMinutes('')}
						type='number'
						value={durationMinutes}
					/>
				</div>
				<div className='w-40 space-y-1'>
					<Label htmlFor={`${idPrefix}-preview-starts-in`}>Starts in (minutes)</Label>
					<ClearableInput
						id={`${idPrefix}-preview-starts-in`}
						clearLabel='Clear'
						onChange={(e) => setStartsInMinutes(e.target.value)}
						onClear={() => setStartsInMinutes('')}
						type='number'
						value={startsInMinutes}
					/>
				</div>
				<div className='w-48 space-y-1'>
					<Label htmlFor={`${idPrefix}-preview-active`}>Member's other active bookings</Label>
					<ClearableInput
						id={`${idPrefix}-preview-active`}
						clearLabel='Clear'
						onChange={(e) => setActiveBookingsForMember(e.target.value)}
						onClear={() => setActiveBookingsForMember('')}
						type='number'
						value={activeBookingsForMember}
					/>
				</div>
			</div>

			<Button
				disabled={isPending}
				onClick={handlePreview}
				size='sm'
				type='button'
				variant='outline'
			>
				<Icon isLoading={isPending} name='Play' />
				Preview
			</Button>

			{previewError && <p className='text-destructive text-sm'>Couldn't run the preview.</p>}

			{result && (
				<p className='text-sm'>
					{!result.matched
						? "Doesn't match this sample — the rule wouldn't apply."
						: result.decision === 'allow'
							? 'Matches, but allows the booking.'
							: result.decision === 'require_approval'
								? 'Matches — this sample would need approval.'
								: `Matches — this sample would be denied${
										result.reasons[0] ? `: "${result.reasons[0].message}"` : ''
									}.`}
				</p>
			)}
		</div>
	);
}

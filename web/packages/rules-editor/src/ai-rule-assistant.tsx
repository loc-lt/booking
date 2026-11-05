import { Button, ClearableInput, Icon, Label } from '@booking-core/ui';
import { useState } from 'react';
import { type ParsedRuleDraft, parsePlainLanguageRule } from './plain-language';

/**
 * The demo's "AI moment" (docs/demo-plan.md step 6): plain language → a
 * structured rule draft. This is a mocked heuristic, not a real model call —
 * deterministic and offline, same as the rest of this app's mocks. Either
 * way, the result is only ever a draft: nothing is created until the admin
 * reviews it, previews it and presses Create rule themselves
 * (docs/domain/rules.md: "The model never publishes").
 */
export function AiRuleAssistant({ onGenerate }: { onGenerate: (draft: ParsedRuleDraft) => void }) {
	const [text, setText] = useState('');
	const [status, setStatus] = useState<'idle' | 'generated' | 'unrecognised'>('idle');
	const [lastDraft, setLastDraft] = useState<ParsedRuleDraft>();

	function handleGenerate() {
		const draft = parsePlainLanguageRule(text);
		if (!draft) {
			setStatus('unrecognised');
			setLastDraft(undefined);
			return;
		}
		setStatus('generated');
		setLastDraft(draft);
		onGenerate(draft);
	}

	return (
		<div className='flex flex-col gap-2 rounded-md border border-dashed p-3'>
			<Label htmlFor='ai-rule-assistant-input'>Describe the rule in plain language</Label>
			<div className='flex gap-2'>
				<ClearableInput
					id='ai-rule-assistant-input'
					clearLabel='Clear'
					onChange={(e) => setText(e.target.value)}
					onClear={() => setText('')}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							handleGenerate();
						}
					}}
					placeholder='Guests book at most 2 hours'
					value={text}
				/>
				<Button disabled={!text.trim()} onClick={handleGenerate} type='button'>
					<Icon name='Sparkles' />
					Generate draft
				</Button>
			</div>

			{status === 'generated' && lastDraft && (
				<p className='text-muted-foreground text-sm'>
					Based on: {lastDraft.matchedPhrases.join(', ') || 'your wording'} — review and preview
					below before publishing.
				</p>
			)}
			{status === 'unrecognised' && (
				<p className='text-destructive text-sm'>
					Couldn't recognise a rule in that — try different wording, or build it manually below.
				</p>
			)}
		</div>
	);
}

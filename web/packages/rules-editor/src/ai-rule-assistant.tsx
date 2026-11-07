import { Button, ClearableInput, Icon, Label } from '@booking-core/ui';
import { useState } from 'react';
import { type ParsedRuleDraft, parsePlainLanguageRule } from './plain-language';

/**
 * TEMP: every phrasing `parsePlainLanguageRule` (plain-language.ts) actually
 * recognises, straight from its own test cases — one button per prompt, so
 * trying each one doesn't depend on remembering the exact keywords. The last
 * one is a deliberate non-match, to see the "couldn't recognise" state too.
 * Remove this block (and the row that renders it below) once it's no longer
 * needed for testing.
 */
const TEST_PROMPTS = [
	'Guests book at most 2 hours',
	'Bookings over 4 hours need approval',
	'Phone booths closed for maintenance',
	'Guests are not allowed to book',
	'Only staff can book meeting rooms',
	'Meeting rooms need approval',
	'Members book at most 1 hour 30 minutes',
	'The sky is blue today',
];

/**
 * The demo's "AI moment" (docs/demo-plan.md step 6): plain language → a
 * structured rule draft. This is a mocked heuristic, not a real model call —
 * deterministic and offline, same as the rest of this app's mocks. Either
 * way, the result is only ever a draft: nothing is created until the admin
 * reviews it, optionally checks its impact, and presses Create rule
 * themselves (docs/domain/rules.md: "The model never publishes").
 */
export function AiRuleAssistant({ onGenerate }: { onGenerate: (draft: ParsedRuleDraft) => void }) {
	const [text, setText] = useState('');
	const [status, setStatus] = useState<'idle' | 'generated' | 'unrecognised'>('idle');
	const [lastDraft, setLastDraft] = useState<ParsedRuleDraft>();

	function handleGenerate(value: string) {
		const draft = parsePlainLanguageRule(value);
		if (!draft) {
			setStatus('unrecognised');
			setLastDraft(undefined);
			return;
		}
		setStatus('generated');
		setLastDraft(draft);
		onGenerate(draft);
	}

	function handleTestPrompt(prompt: string) {
		setText(prompt);
		handleGenerate(prompt);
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
							handleGenerate(text);
						}
					}}
					placeholder='Guests book at most 2 hours'
					value={text}
				/>
				<Button disabled={!text.trim()} onClick={() => handleGenerate(text)} type='button'>
					<Icon name='Sparkles' />
					Generate draft
				</Button>
			</div>

			{status === 'generated' && lastDraft && (
				<p className='text-muted-foreground text-sm'>
					Based on: {lastDraft.matchedPhrases.join(', ') || 'your wording'} — review below, and
					optionally check its impact, before publishing.
				</p>
			)}
			{status === 'unrecognised' && (
				<p className='text-destructive text-sm'>
					Couldn't recognise a rule in that — try different wording, or build it manually below.
				</p>
			)}

			<div className='flex flex-col gap-1.5 border-t pt-2'>
				<span className='text-muted-foreground text-xs'>
					Test prompts (temporary, every phrasing the parser recognises):
				</span>
				<div className='flex flex-wrap gap-1.5'>
					{TEST_PROMPTS.map((prompt) => (
						<Button
							key={prompt}
							onClick={() => handleTestPrompt(prompt)}
							size='sm'
							type='button'
							variant='outline'
						>
							{prompt}
						</Button>
					))}
				</div>
			</div>
		</div>
	);
}

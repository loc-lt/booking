import { previewRuleOp } from '@booking-core/api-client';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { RulePreviewPanel } from './rule-preview-panel';

// Calls the real mock evaluator directly (no network) — the same function
// the console's rules screen and the shared mock server use, so this story
// previews exactly like the real app does (docs/domain/rules.md).
const meta = {
	title: 'rules-editor/RulePreviewPanel',
	component: RulePreviewPanel,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		idPrefix: 'story',
		draft: {
			consequence: 'deny',
			when: {
				and: [
					{ in: ['guest', { var: 'user.groups' }] },
					{ '>': [{ var: 'booking.durationMinutes' }, 120] },
				],
			},
		},
		onPreview: async (request) => previewRuleOp(request).body,
	},
} satisfies Meta<typeof RulePreviewPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

// Default sample (180 min, member in "guest") denies — click Preview to see it.
export const DenyRule: Story = {};

export const RequireApprovalRule: Story = {
	args: {
		draft: {
			consequence: 'require_approval',
			when: { '>': [{ var: 'booking.durationMinutes' }, 240] },
		},
	},
};

export const AlwaysAppliesDenyRule: Story = {
	args: {
		draft: { consequence: 'deny', when: null },
	},
};

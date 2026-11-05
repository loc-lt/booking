import type { Meta, StoryObj } from '@storybook/react-vite';
import { AiRuleAssistant } from './ai-rule-assistant';

const meta = {
	title: 'rules-editor/AiRuleAssistant',
	component: AiRuleAssistant,
	tags: ['autodocs'],
	parameters: { layout: 'padded' },
	args: {
		onGenerate: () => {},
	},
} satisfies Meta<typeof AiRuleAssistant>;

export default meta;
type Story = StoryObj<typeof meta>;

// Type the demo script's own line into the input and press "Generate draft"
// (or Enter) to see it turn into a rule draft — a real parse, not a canned
// response (see plain-language.ts).
export const Empty: Story = {};

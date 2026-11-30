import { Button, Icon } from '@booking-core/ui';
import type { ComponentProps } from 'react';

type EditorActionProps = Pick<
	ComponentProps<typeof Button>,
	'onClick' | 'disabled' | 'className' | 'aria-label'
> & {
	action: 'add' | 'edit';
	subject: string;
};

/** Opens an editor; form submission and lifecycle actions use their own buttons. */
export function EditorAction({ action, subject, className = '', ...props }: EditorActionProps) {
	return (
		<Button {...props} type='button' variant='outline' size='sm' className={`w-fit ${className}`}>
			<Icon name={action === 'add' ? 'Plus' : 'Pencil'} />
			{action === 'add' ? 'Add' : 'Edit'} {subject}
		</Button>
	);
}

import type { ReactElement, ReactNode } from 'react';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '../ui/dialog';

type Props = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title?: ReactNode;
	description?: ReactNode;
	trigger?: ReactElement;
	children: ReactNode;
	/** Extra classes for the dialog box itself, e.g. a wider `sm:max-w-4xl`. */
	contentClassName?: string;
};

export function Modal({
	open,
	onOpenChange,
	title,
	description,
	trigger,
	children,
	contentClassName,
}: Props) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			{trigger && <DialogTrigger render={trigger} />}
			<DialogContent className={contentClassName}>
				{(title || description) && (
					<DialogHeader>
						{title && <DialogTitle className='text-2xl font-bold'>{title}</DialogTitle>}
						{description && <DialogDescription>{description}</DialogDescription>}
					</DialogHeader>
				)}
				{children}
			</DialogContent>
		</Dialog>
	);
}

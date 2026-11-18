import { Icon } from '@booking-core/ui';
import type { ReactNode } from 'react';

export function CollapsibleSection({
	title,
	summary,
	defaultOpen,
	/** Skip the border/rounded box — for when a `Card` already supplies it. */
	bare,
	children,
}: {
	title: string;
	summary: string;
	defaultOpen?: boolean;
	bare?: boolean;
	children: ReactNode;
}) {
	return (
		<details className={`group ${bare ? '' : 'rounded-lg border'}`} open={defaultOpen}>
			<summary
				className={`flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden ${bare ? 'px-4 pt-4 pb-3' : 'p-3'}`}
			>
				<span className='flex items-center gap-2 text-sm font-medium'>
					<Icon
						className='text-muted-foreground transition-transform group-open:rotate-90'
						name='ChevronRight'
					/>
					{title}
				</span>
				<span className='text-muted-foreground truncate text-sm'>{summary}</span>
			</summary>
			<div className={bare ? 'px-4 pb-4' : 'border-t p-3'}>{children}</div>
		</details>
	);
}

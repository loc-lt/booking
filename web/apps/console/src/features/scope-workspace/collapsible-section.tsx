import { Icon } from '@booking-core/ui';
import type { ReactNode } from 'react';

export function CollapsibleSection({
	title,
	summary,
	defaultOpen,
	children,
}: {
	title: string;
	summary: string;
	defaultOpen?: boolean;
	children: ReactNode;
}) {
	return (
		<details className='group rounded-lg border' open={defaultOpen}>
			<summary className='flex cursor-pointer list-none items-center justify-between gap-3 p-3 [&::-webkit-details-marker]:hidden'>
				<span className='flex items-center gap-2 text-sm font-medium'>
					<Icon
						className='text-muted-foreground transition-transform group-open:rotate-90'
						name='ChevronRight'
					/>
					{title}
				</span>
				<span className='text-muted-foreground truncate text-sm'>{summary}</span>
			</summary>
			<div className='border-t p-3'>{children}</div>
		</details>
	);
}

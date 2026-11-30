import { Icon } from '@booking-core/ui';
import { Link } from '@tanstack/react-router';

const LABELS = {
	'/resource-types': 'Manage resources',
	'/forms': 'Manage forms',
	'/rules': 'Manage rules',
	'/services': 'Manage services',
	'/blackouts': 'Manage blackouts',
} as const;

/** Consistent shortcuts from settings cards to their management pages. */
export function ManagementLink({ to }: { to: keyof typeof LABELS }) {
	return (
		<Link
			to={to}
			className='text-primary focus-visible:outline-ring inline-flex items-center gap-1.5 rounded-sm text-sm font-medium whitespace-nowrap underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4'
		>
			{LABELS[to]}
			<Icon name='ArrowRight' className='size-4' />
		</Link>
	);
}

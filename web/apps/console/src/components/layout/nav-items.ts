import {
	Boxes,
	CalendarClock,
	CalendarDays,
	CalendarOff,
	ClipboardCheck,
	MapPinned,
	ShieldCheck,
} from 'lucide-react';
import type { ComponentType } from 'react';

export interface NavItem {
	to:
		| '/resource-types'
		| '/approvals'
		| '/bookings'
		| '/booking-calendar'
		| '/sites'
		| '/rules'
		| '/blackouts';
	label: string;
	icon: ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
	{ icon: CalendarClock, label: 'Calendar', to: '/booking-calendar' },
	{ icon: ClipboardCheck, label: 'Approvals', to: '/approvals' },
	{ icon: CalendarDays, label: 'Bookings', to: '/bookings' },
	{ icon: MapPinned, label: 'Sites', to: '/sites' },
	{ icon: Boxes, label: 'Resource', to: '/resource-types' },
	{ icon: ShieldCheck, label: 'Rules', to: '/rules' },
	{ icon: CalendarOff, label: 'Blackouts & openings', to: '/blackouts' },
];

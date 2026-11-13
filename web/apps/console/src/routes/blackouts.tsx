import { createFileRoute } from '@tanstack/react-router';
import { BlackoutsPage } from '@/features/blackouts';

export const Route = createFileRoute('/blackouts')({
	component: BlackoutsPage,
});

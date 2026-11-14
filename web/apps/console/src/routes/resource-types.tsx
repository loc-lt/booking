import { createFileRoute } from '@tanstack/react-router';
import { ScopeWorkspacePage } from '@/features/scope-workspace';

export const Route = createFileRoute('/resource-types')({
	component: ScopeWorkspacePage,
});

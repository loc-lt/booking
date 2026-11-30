import { createFileRoute } from '@tanstack/react-router';
import { FormsPage } from '../features/forms/forms-page';
export const Route = createFileRoute('/forms')({ component: FormsPage });

import type { PaymentStatus } from '@booking-core/api-client';
import { Badge, type badgeVariants } from '@booking-core/ui';
import { PAYMENT_STATUS_LABELS } from './payment-utils';

type BadgeVariant = NonNullable<Parameters<typeof badgeVariants>[0]>['variant'];

const STATUS_VARIANTS: Record<PaymentStatus, BadgeVariant> = {
	pending: 'secondary',
	expired: 'outline',
	partially_refunded: 'secondary',
	waived: 'outline',
	paid: 'default',
	failed: 'destructive',
	refund_pending: 'secondary',
	refunded: 'outline',
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
	return <Badge variant={STATUS_VARIANTS[status]}>{PAYMENT_STATUS_LABELS[status]}</Badge>;
}

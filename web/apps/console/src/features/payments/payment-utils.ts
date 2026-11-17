import type { Payment, PaymentStatus } from '@booking-core/api-client';

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
	pending: 'Pending',
	paid: 'Paid',
	failed: 'Failed',
	refund_pending: 'Refund pending',
	refunded: 'Refunded',
};

const paymentTimestampFormatter = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
	timeZone: 'UTC',
});

/**
 * `amountMinor` follows the currency's ISO 4217 fraction digits: USD cents
 * divide by 100, while zero-decimal currencies such as VND do not.
 */
export function formatPaymentAmount(amountMinor: number, currency: string): string {
	try {
		const formatter = new Intl.NumberFormat(undefined, {
			style: 'currency',
			currency,
		});
		const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
		return formatter.format(amountMinor / 10 ** fractionDigits);
	} catch {
		return `${amountMinor.toLocaleString()} ${currency}`;
	}
}

export function formatPaymentMethod(method: string | undefined): string {
	return method ? method.replaceAll('_', ' ') : 'Not recorded';
}

/**
 * Payment timestamps carry the site's wall-clock time and offset. Read the
 * literal date/time digits through UTC so a remote operator's browser cannot
 * silently convert them into the operator's own timezone.
 */
export function formatPaymentTimestamp(iso: string): string {
	const wallClock = new Date(`${iso.slice(0, 16)}:00Z`);
	return Number.isNaN(wallClock.getTime()) ? iso : paymentTimestampFormatter.format(wallClock);
}

/** Reconciliation only exposes a safe desk action while payment is unresolved. */
export function canMarkPaymentPaid(payment: Payment): boolean {
	return payment.status === 'pending';
}

export function shortReference(id: string): string {
	return `${id.slice(0, 8)}…`;
}

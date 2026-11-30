import type { Payment, PaymentStatus } from '@booking-core/api-client';

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
	pending: 'Pending',
	expired: 'Expired',
	partially_refunded: 'Partially refunded',
	waived: 'Waived',
	paid: 'Paid',
	failed: 'Failed',
	refund_pending: 'Refund pending',
	refunded: 'Refunded',
};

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

export function canMarkPaymentPaid(payment: Payment): boolean {
	return payment.status === 'pending';
}

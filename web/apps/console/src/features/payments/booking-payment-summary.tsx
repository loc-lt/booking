import {
	getGetPaymentQueryKey,
	getListBookingsQueryKey,
	useGetPayment,
} from '@booking-core/api-client';
import { formatDateTime, getErrorCode } from '@booking-core/booking-ui';
import {
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
	Icon,
	Skeleton,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { MarkPaymentPaidAction } from './mark-payment-paid-action';
import { PaymentStatusBadge } from './payment-status-badge';
import { formatPaymentAmount, formatPaymentMethod } from './payment-utils';

export function BookingPaymentSummary({
	paymentId,
	onBookingChanged,
}: {
	paymentId: string;
	onBookingChanged: () => void;
}) {
	const queryClient = useQueryClient();
	const paymentQuery = useGetPayment(paymentId);

	function handleMarkedPaid() {
		queryClient.invalidateQueries({ queryKey: getGetPaymentQueryKey(paymentId) });
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
		onBookingChanged();
	}

	const payment = paymentQuery.data;

	return (
		<Card>
			<CardHeader>
				<CardTitle className='flex items-center gap-2'>
					<Icon className='text-muted-foreground' name='Wallet' />
					Payment
				</CardTitle>
				{payment && (
					<CardAction>
						<PaymentStatusBadge status={payment.status} />
					</CardAction>
				)}
			</CardHeader>

			<CardContent className='flex flex-col gap-4'>
				{paymentQuery.isPending ? <Skeleton className='h-20 w-full' /> : null}
				{paymentQuery.error ? (
					<p className='text-destructive text-sm'>
						Couldn't load the payment ({getErrorCode(paymentQuery.error)}).
					</p>
				) : null}

				{payment ? (
					<>
						<div className='bg-muted/50 rounded-lg p-4'>
							<p className='text-muted-foreground text-xs tracking-wide uppercase'>Amount</p>
							<p className='text-2xl font-semibold'>
								{formatPaymentAmount(payment.amountMinor, payment.currency)}
							</p>
							<p className='text-muted-foreground mt-1 text-xs'>
								{formatDateTime(payment.createdAt)}
							</p>
						</div>

						<dl className='flex flex-col gap-3 text-sm'>
							<div className='flex items-center justify-between gap-4'>
								<dt className='text-muted-foreground'>Method</dt>
								<dd className='capitalize'>{formatPaymentMethod(payment.method)}</dd>
							</div>
							{payment.gatewayRef && (
								<div className='flex items-center justify-between gap-4'>
									<dt className='text-muted-foreground'>Reference</dt>
									<dd className='font-mono text-xs'>{payment.gatewayRef}</dd>
								</div>
							)}
							{payment.refundedAmountMinor ? (
								<div className='flex items-center justify-between gap-4'>
									<dt className='text-muted-foreground'>Refunded</dt>
									<dd>{formatPaymentAmount(payment.refundedAmountMinor, payment.currency)}</dd>
								</div>
							) : null}
						</dl>

						<MarkPaymentPaidAction onMarkedPaid={handleMarkedPaid} payment={payment} />
					</>
				) : null}
			</CardContent>
		</Card>
	);
}

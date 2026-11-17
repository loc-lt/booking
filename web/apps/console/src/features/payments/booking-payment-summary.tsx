import {
	getGetPaymentQueryKey,
	getListBookingsQueryKey,
	getListPaymentsNeedingReconciliationQueryKey,
	useGetPayment,
} from '@booking-core/api-client';
import { getErrorCode } from '@booking-core/booking-ui';
import { Skeleton } from '@booking-core/ui';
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
		queryClient.invalidateQueries({
			queryKey: getListPaymentsNeedingReconciliationQueryKey(),
		});
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
		onBookingChanged();
	}

	return (
		<section className='border-border flex flex-col gap-3 border-t pt-4'>
			<h4 className='text-sm font-medium'>Payment</h4>

			{paymentQuery.isPending ? <Skeleton className='h-20 w-full' /> : null}
			{paymentQuery.error ? (
				<p className='text-destructive text-sm'>
					Couldn't load the payment ({getErrorCode(paymentQuery.error)}).
				</p>
			) : null}

			{paymentQuery.data ? (
				<>
					<dl className='grid grid-cols-2 gap-x-4 gap-y-3 text-sm'>
						<div className='flex flex-col gap-1'>
							<dt className='text-muted-foreground text-xs'>Status</dt>
							<dd>
								<PaymentStatusBadge status={paymentQuery.data.status} />
							</dd>
						</div>
						<div className='flex flex-col gap-1'>
							<dt className='text-muted-foreground text-xs'>Amount</dt>
							<dd className='font-medium'>
								{formatPaymentAmount(paymentQuery.data.amountMinor, paymentQuery.data.currency)}
							</dd>
						</div>
						<div className='flex flex-col gap-1'>
							<dt className='text-muted-foreground text-xs'>Method</dt>
							<dd className='capitalize'>{formatPaymentMethod(paymentQuery.data.method)}</dd>
						</div>
						<div className='flex flex-col gap-1'>
							<dt className='text-muted-foreground text-xs'>Refunded</dt>
							<dd>
								{formatPaymentAmount(
									paymentQuery.data.refundedAmountMinor ?? 0,
									paymentQuery.data.currency,
								)}
							</dd>
						</div>
					</dl>

					<MarkPaymentPaidAction
						onMarkedPaid={handleMarkedPaid}
						payment={paymentQuery.data}
						source='booking_details'
					/>
				</>
			) : null}
		</section>
	);
}

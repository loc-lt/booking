import { type Booking, useGetPayment } from '@booking-core/api-client';
import { formatTimeRange } from '@booking-core/booking-ui';
import { BookingActionsCell, formatWaitingTime } from '../bookings';
import { PaymentStatusBadge } from '../payments';

function RowPaymentBadge({ paymentId }: { paymentId: string }) {
	const paymentQuery = useGetPayment(paymentId);
	return paymentQuery.data ? <PaymentStatusBadge status={paymentQuery.data.status} /> : null;
}

export function ApprovalQueueRow({
	booking,
	now,
	onChanged,
	onView,
	resourceLabel,
}: {
	booking: Booking;
	now: Date;
	onChanged: () => void;
	onView: () => void;
	resourceLabel: string;
}) {
	const fieldCount = Object.keys(booking.customFieldValues).length;

	return (
		<div className='flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3'>
			<button
				className='flex min-w-0 flex-col items-start gap-0.5 text-left'
				onClick={onView}
				type='button'
			>
				<span className='flex flex-wrap items-baseline gap-x-2'>
					<span className='text-sm font-medium hover:underline'>{resourceLabel}</span>
					<span className='text-muted-foreground text-sm'>
						{formatTimeRange(booking.start, booking.end)}
					</span>
				</span>
				<span className='text-muted-foreground text-xs'>
					Requested {formatWaitingTime(booking.createdAt, now)} ago · member{' '}
					<span className='font-mono' title={booking.memberId}>
						{booking.memberId.slice(0, 8)}…
					</span>
					{fieldCount > 0 && ` · ${fieldCount} field${fieldCount === 1 ? '' : 's'}`}
				</span>
			</button>

			<div className='flex items-center gap-3'>
				{booking.paymentId && <RowPaymentBadge paymentId={booking.paymentId} />}
				<BookingActionsCell booking={booking} onChanged={onChanged} onView={onView} />
			</div>
		</div>
	);
}

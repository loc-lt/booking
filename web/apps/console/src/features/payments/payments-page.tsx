import {
	ApiError,
	getListBookingsQueryKey,
	getListPaymentsNeedingReconciliationQueryKey,
	type Payment,
	useListBookings,
	useListPaymentsNeedingReconciliation,
	useListResources,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { DataTable, type DataTableColumn, RefreshButton } from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { MarkPaymentPaidAction } from './mark-payment-paid-action';
import { PaymentStatusBadge } from './payment-status-badge';
import { formatPaymentAmount, formatPaymentTimestamp, shortReference } from './payment-utils';

const PAGE_LIMIT = 100;

function errorCode(error: unknown): string {
	return error instanceof ApiError ? error.code : 'UNKNOWN_ERROR';
}

export function PaymentsPage() {
	const queryClient = useQueryClient();
	const paymentsQuery = useListPaymentsNeedingReconciliation({ limit: PAGE_LIMIT });
	const bookingsQuery = useListBookings({ limit: PAGE_LIMIT });
	const resourcesQuery = useListResources({ limit: PAGE_LIMIT });
	const trackedView = useRef(false);

	const payments = paymentsQuery.data?.data ?? [];
	const bookingsById = new Map(
		(bookingsQuery.data?.data ?? []).map((booking) => [booking.id, booking]),
	);
	const resourceLabelsById = new Map(
		(resourcesQuery.data?.data ?? []).map((resource) => [resource.id, resource.label]),
	);

	useEffect(() => {
		if (paymentsQuery.isPending || trackedView.current) return;
		trackedView.current = true;
		trackEvent('payments_reconciliation_viewed', { resultsCount: payments.length });
	}, [payments.length, paymentsQuery.isPending]);

	function handleMarkedPaid() {
		queryClient.invalidateQueries({
			queryKey: getListPaymentsNeedingReconciliationQueryKey(),
		});
		queryClient.invalidateQueries({ queryKey: getListBookingsQueryKey() });
	}

	function refresh() {
		paymentsQuery.refetch();
		bookingsQuery.refetch();
		resourcesQuery.refetch();
	}

	const columns: DataTableColumn<Payment>[] = [
		{
			id: 'booking',
			header: 'Booking',
			cell: (payment) => {
				const booking = bookingsById.get(payment.bookingId);
				const resourceLabel = booking ? resourceLabelsById.get(booking.resourceId) : undefined;
				return (
					<div className='flex flex-col'>
						<span className='font-medium'>{resourceLabel ?? 'Booking'}</span>
						<span className='text-muted-foreground font-mono text-xs' title={payment.bookingId}>
							{shortReference(payment.bookingId)}
						</span>
					</div>
				);
			},
		},
		{
			id: 'amount',
			header: 'Amount',
			cell: (payment) => formatPaymentAmount(payment.amountMinor, payment.currency),
		},
		{
			id: 'expired',
			header: 'Hold expired',
			cell: (payment) => (payment.expiresAt ? formatPaymentTimestamp(payment.expiresAt) : '—'),
		},
		{
			id: 'status',
			header: 'Status',
			cell: (payment) => <PaymentStatusBadge status={payment.status} />,
		},
		{
			id: 'actions',
			header: 'Actions',
			align: 'right',
			cell: (payment) => (
				<MarkPaymentPaidAction
					onMarkedPaid={handleMarkedPaid}
					payment={payment}
					source='reconciliation'
				/>
			),
		},
	];

	return (
		<div className='mx-auto flex max-w-5xl flex-col gap-4'>
			<div className='flex flex-wrap items-start justify-between gap-4'>
				<div>
					<h1 className='text-xl font-semibold'>Payment reconciliation</h1>
					<p className='text-muted-foreground text-sm'>
						Review unresolved gateway payments. Record a desk payment only after confirming that the
						money was received.
					</p>
				</div>
				<RefreshButton
					disabled={
						paymentsQuery.isFetching || bookingsQuery.isFetching || resourcesQuery.isFetching
					}
					onClick={refresh}
				/>
			</div>

			{paymentsQuery.error ? (
				<p className='text-destructive text-sm'>
					Couldn't load payments ({errorCode(paymentsQuery.error)}).
				</p>
			) : null}

			{bookingsQuery.error || resourcesQuery.error ? (
				<p className='text-destructive text-sm'>
					Payments loaded, but some booking labels are unavailable (
					{errorCode(bookingsQuery.error ?? resourcesQuery.error)}).
				</p>
			) : null}

			{paymentsQuery.data?.nextCursor ? (
				<p className='text-muted-foreground text-sm'>
					Showing the first {PAGE_LIMIT} payments. Resolve these before reviewing the next page.
				</p>
			) : null}

			<DataTable
				columns={columns}
				data={payments}
				emptyLabel='No payments need reconciliation.'
				getRowId={(payment) => payment.id}
				isLoading={paymentsQuery.isPending}
				rowHeight={52}
			/>
		</div>
	);
}

import { type Payment, useMarkPaymentPaid } from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import { getErrorCode, getErrorDetail } from '@booking-core/booking-ui';
import { Button, ClearableInput, ConfirmationModal, Icon, Label } from '@booking-core/ui';
import { useState } from 'react';
import { canMarkPaymentPaid, formatPaymentAmount } from './payment-utils';

export type PaymentActionSource = 'booking_details' | 'reconciliation';

export function MarkPaymentPaidAction({
	payment,
	source,
	onMarkedPaid,
}: {
	payment: Payment;
	source: PaymentActionSource;
	onMarkedPaid: (payment: Payment) => void;
}) {
	const [open, setOpen] = useState(false);
	const [note, setNote] = useState('');
	const mutation = useMarkPaymentPaid();

	if (!canMarkPaymentPaid(payment)) return null;

	function handleOpenChange(nextOpen: boolean) {
		setOpen(nextOpen);
		if (nextOpen) {
			mutation.reset();
			return;
		}
		if (!mutation.isPending) setNote('');
	}

	function handleConfirm() {
		mutation.mutate(
			{
				paymentId: payment.id,
				data: note.trim() ? { note: note.trim() } : {},
			},
			{
				onSuccess: (updatedPayment) => {
					trackEvent('payment_marked_paid', { source });
					setOpen(false);
					setNote('');
					onMarkedPaid(updatedPayment);
				},
			},
		);
	}

	const errorDetail = getErrorDetail(mutation.error);

	return (
		<>
			<Button onClick={() => setOpen(true)} size='sm' type='button' variant='outline'>
				<Icon name='CircleDollarSign' />
				Mark paid
			</Button>

			<ConfirmationModal
				cancelLabel='Not yet'
				confirmLabel='Record payment'
				dangerous
				description={
					<>
						Confirm that {formatPaymentAmount(payment.amountMinor, payment.currency)} was received
						outside the gateway. This may advance an awaiting-payment booking and cannot be undone
						here.
					</>
				}
				icon='CircleDollarSign'
				isConfirming={mutation.isPending}
				onConfirm={handleConfirm}
				onOpenChange={handleOpenChange}
				open={open}
				title='Record desk payment?'
			>
				<div className='flex flex-col gap-2'>
					<Label htmlFor={`payment-note-${payment.id}`}>Note (optional)</Label>
					<ClearableInput
						clearLabel='Clear note'
						disabled={mutation.isPending}
						id={`payment-note-${payment.id}`}
						onChange={(event) => setNote(event.target.value)}
						onClear={() => setNote('')}
						placeholder='Cash receipt or operator note'
						value={note}
					/>
					{mutation.error ? (
						<p className='text-destructive text-sm'>
							{errorDetail ?? `Couldn't record the payment (${getErrorCode(mutation.error)}).`}
						</p>
					) : null}
				</div>
			</ConfirmationModal>
		</>
	);
}

import type { Booking, BookingStatus, FieldDefinition } from '@booking-core/api-client';
import { FieldValueView, type ReferenceOption } from '@booking-core/custom-fields';
import { Button, ClearableInput, ConfirmationModal, Icon } from '@booking-core/ui';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import {
	canApproveBooking,
	canCancelBooking,
	canCheckInBooking,
	canRejectBooking,
} from './booking-actions-available';
import { BookingExtrasSummary, formatBookingMoney } from './booking-extras';
import { BookingStatusBadge } from './booking-status-badge';
import { formatTimeRange } from './format-date-time';

export interface BookingDetailsPanelProps {
	booking: Booking;
	/** Shown as the title; falls back to a generic placeholder when omitted. */
	resourceLabel?: string;
	renderResource?: (booking: Booking) => ReactNode;
	statusLabels?: Partial<Record<BookingStatus, string>>;
	/** The resource type's configured fields, to show the booking's own `customFieldValues`. */
	fields?: FieldDefinition[];
	referenceOptions?: Record<string, ReferenceOption[]>;
	/** Omit an action to hide it entirely, regardless of what the booking's status would otherwise allow. */
	onCheckIn?: () => void;
	onCancel?: () => void;
	onApprove?: () => void;
	onReject?: (reason: string) => void;
	isCheckingIn?: boolean;
	isCancelling?: boolean;
	isApproving?: boolean;
	isRejecting?: boolean;
	/** Defaults to `new Date()` — override in a story/test to pin the check-in window. */
	now?: Date;
	/** A denial or error banner from the caller's own mutation. */
	error?: ReactNode;
	/** Skip the title/time/status header when the caller renders its own booking summary. */
	hideHeader?: boolean;
	/** Skip the custom fields when the caller renders them itself, e.g. in its own section. */
	hideFields?: boolean;
	checkInLabel?: string;
	cancelLabel?: string;
	approveLabel?: string;
	rejectLabel?: string;
	rejectReasonPlaceholder?: string;
	approveConfirmDescription?: ReactNode;
	cancelConfirmDescription?: ReactNode;
}

/** Read-only view of a booking, clicked from the grid or month overview — with status-appropriate actions. */
export function BookingDetailsPanel({
	booking,
	resourceLabel,
	renderResource,
	statusLabels,
	fields = [],
	referenceOptions,
	onCheckIn,
	onCancel,
	onApprove,
	onReject,
	isCheckingIn = false,
	isCancelling = false,
	isApproving = false,
	isRejecting = false,
	now = new Date(),
	error,
	hideHeader = false,
	hideFields = false,
	checkInLabel = 'Check in',
	cancelLabel = 'Cancel booking',
	approveLabel = 'Approve',
	rejectLabel = 'Reject',
	rejectReasonPlaceholder = 'Reason shown to the member',
	approveConfirmDescription = 'The member will be notified that their booking is confirmed.',
	cancelConfirmDescription = 'The member will need to book again if they still need the resource.',
}: BookingDetailsPanelProps) {
	fields = booking.formSnapshot?.fields ?? fields;
	const [isApproveOpen, setIsApproveOpen] = useState(false);
	const [isRejectOpen, setIsRejectOpen] = useState(false);
	const [isCancelOpen, setIsCancelOpen] = useState(false);
	const [reason, setReason] = useState('');

	// Reset when switching bookings or when a successful action updates the
	// current booking's status. Pending/failed requests leave the modal open.
	// biome-ignore lint/correctness/useExhaustiveDependencies: booking.id and booking.status are reset triggers, not values read by the effect body.
	useEffect(() => {
		setIsApproveOpen(false);
		setIsRejectOpen(false);
		setIsCancelOpen(false);
		setReason('');
	}, [booking.id, booking.status]);

	const canCheckIn = canCheckInBooking(booking, onCheckIn, now);
	const canCancel = canCancelBooking(booking, onCancel);
	const canApprove = canApproveBooking(booking, onApprove);
	const canReject = canRejectBooking(booking, onReject);

	const handleApprove = () => {
		onApprove?.();
	};

	const handleReject = () => {
		onReject?.(reason);
	};

	const handleCancel = () => {
		onCancel?.();
	};

	return (
		<div className='flex flex-col gap-4'>
			{!hideHeader && (
				<>
					<div>
						<h3 className='text-lg font-medium'>
							{renderResource ? renderResource(booking) : (resourceLabel ?? 'Resource')}
						</h3>
						<p className='text-muted-foreground text-sm'>
							{formatTimeRange(booking.start, booking.end)}
						</p>
					</div>

					<div>
						<BookingStatusBadge labels={statusLabels} status={booking.status} />
					</div>
				</>
			)}

			{!hideFields && fields.length > 0 ? (
				<div className='flex flex-col gap-1.5'>
					{fields.map((field) => (
						<FieldValueView
							field={field}
							key={field.key}
							referenceOptions={referenceOptions}
							value={booking.customFieldValues[field.key]}
						/>
					))}
				</div>
			) : null}

			<BookingExtrasSummary extras={booking.extras ?? []} />
			{booking.totalAmountMinor !== undefined && booking.currency && (
				<p className='font-medium'>
					Total: {formatBookingMoney(booking.totalAmountMinor, booking.currency)}
				</p>
			)}
			{error}

			<div className='flex flex-col gap-2'>
				{canApprove || canReject ? (
					<div className='flex gap-2'>
						{canReject ? (
							<Button
								className='flex-1'
								disabled={isRejecting}
								onClick={() => setIsRejectOpen(true)}
								type='button'
								variant='outline'
							>
								<Icon name='X' />
								{rejectLabel}
							</Button>
						) : null}
						{canApprove ? (
							<Button
								className='flex-1'
								disabled={isApproving}
								onClick={() => setIsApproveOpen(true)}
								type='button'
							>
								<Icon name='Check' />
								{approveLabel}
							</Button>
						) : null}
					</div>
				) : null}
				{canCheckIn ? (
					<Button disabled={isCheckingIn} onClick={onCheckIn} type='button'>
						<Icon name='LogIn' />
						{checkInLabel}
					</Button>
				) : null}
				{canCancel ? (
					<Button
						disabled={isCancelling}
						onClick={() => setIsCancelOpen(true)}
						type='button'
						variant='destructive'
					>
						<Icon name='Ban' />
						{cancelLabel}
					</Button>
				) : null}
			</div>

			<ConfirmationModal
				cancelLabel='Cancel'
				confirmLabel={approveLabel}
				description={approveConfirmDescription}
				isConfirming={isApproving}
				onConfirm={handleApprove}
				onOpenChange={setIsApproveOpen}
				open={isApproveOpen}
				title='Approve booking'
			/>

			<ConfirmationModal
				cancelLabel='Cancel'
				confirmDisabled={!reason.trim()}
				confirmLabel={rejectLabel}
				dangerous
				isConfirming={isRejecting}
				onConfirm={handleReject}
				onOpenChange={setIsRejectOpen}
				open={isRejectOpen}
				title='Reject booking'
			>
				<ClearableInput
					clearLabel='Clear'
					onChange={(event) => setReason(event.target.value)}
					onClear={() => setReason('')}
					placeholder={rejectReasonPlaceholder}
					value={reason}
				/>
			</ConfirmationModal>

			<ConfirmationModal
				cancelLabel='Keep booking'
				confirmLabel={cancelLabel}
				dangerous
				description={cancelConfirmDescription}
				isConfirming={isCancelling}
				onConfirm={handleCancel}
				onOpenChange={setIsCancelOpen}
				open={isCancelOpen}
				title='Cancel booking?'
			/>
		</div>
	);
}

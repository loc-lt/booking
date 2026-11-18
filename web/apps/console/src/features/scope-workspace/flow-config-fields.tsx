import type { FlowConfig, PaymentPolicy } from '@booking-core/api-client';
import {
	Checkbox,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';

export const DEFAULT_FLOW_CONFIG: FlowConfig = {
	confirmation: 'instant',
	checkIn: {
		required: true,
		selfCheckInAllowed: true,
		opensMinutesBefore: 15,
		noShowAfterMinutes: 15,
	},
	cancellation: { allowedUntilMinutesBefore: 60 },
};

const CONFIRMATION_ITEMS = [
	{ value: 'instant', label: 'Instant' },
	{ value: 'approval', label: 'Needs approval' },
];

const PAYMENT_MODE_ITEMS: { value: PaymentPolicy['mode']; label: string }[] = [
	{ value: 'none', label: 'Free by default (rules may require payment)' },
	{ value: 'upfront', label: 'Pay before review' },
	{ value: 'confirm', label: 'Pay after approval' },
	{ value: 'complete', label: 'Pay before completion' },
];

export function FlowConfigFields({
	value,
	onChange,
	idPrefix,
}: {
	value: FlowConfig;
	onChange: (next: FlowConfig) => void;
	idPrefix: string;
}) {
	function updatePayment(patch: Partial<PaymentPolicy>) {
		onChange({
			...value,
			payment: {
				mode: 'none',
				per: 'booking',
				holdMinutes: 1,
				...value.payment,
				...patch,
			},
		});
	}

	return (
		<div className='space-y-6'>
			<div className='min-w-0 space-y-1'>
				<Label htmlFor={`${idPrefix}-confirmation`}>Confirmation</Label>
				<Select
					items={CONFIRMATION_ITEMS}
					value={value.confirmation}
					onValueChange={(next) =>
						onChange({ ...value, confirmation: (next ?? 'instant') as FlowConfig['confirmation'] })
					}
				>
					<SelectTrigger className='w-full' id={`${idPrefix}-confirmation`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{CONFIRMATION_ITEMS.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className='space-y-3 rounded-lg border p-3'>
				<p className='text-sm font-medium'>Check-in</p>

				<div className='space-y-2'>
					<div className='flex items-center gap-2'>
						<Checkbox
							id={`${idPrefix}-check-in-required`}
							checked={value.checkIn.required}
							onCheckedChange={(checked) =>
								onChange({ ...value, checkIn: { ...value.checkIn, required: Boolean(checked) } })
							}
						/>
						<Label htmlFor={`${idPrefix}-check-in-required`}>Check-in required</Label>
					</div>
					<div className='flex items-center gap-2'>
						<Checkbox
							id={`${idPrefix}-self-check-in-allowed`}
							checked={value.checkIn.selfCheckInAllowed ?? true}
							onCheckedChange={(checked) =>
								onChange({
									...value,
									checkIn: { ...value.checkIn, selfCheckInAllowed: Boolean(checked) },
								})
							}
						/>
						<Label htmlFor={`${idPrefix}-self-check-in-allowed`}>
							Members can check themselves in
						</Label>
					</div>
				</div>

				<div className='grid grid-cols-2 gap-4'>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-opens-minutes-before`}>Opens (minutes before)</Label>
						<Input
							id={`${idPrefix}-opens-minutes-before`}
							type='number'
							min={0}
							value={value.checkIn.opensMinutesBefore}
							onChange={(e) =>
								onChange({
									...value,
									checkIn: { ...value.checkIn, opensMinutesBefore: Number(e.target.value) },
								})
							}
						/>
					</div>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-no-show-after`}>No-show after (minutes)</Label>
						<Input
							id={`${idPrefix}-no-show-after`}
							type='number'
							min={0}
							value={value.checkIn.noShowAfterMinutes}
							onChange={(e) =>
								onChange({
									...value,
									checkIn: { ...value.checkIn, noShowAfterMinutes: Number(e.target.value) },
								})
							}
						/>
					</div>
				</div>
			</div>

			<div className='min-w-0 space-y-1'>
				<Label htmlFor={`${idPrefix}-cancellation`}>
					Cancellation allowed until (minutes before)
				</Label>
				<Input
					id={`${idPrefix}-cancellation`}
					type='number'
					min={0}
					value={value.cancellation.allowedUntilMinutesBefore}
					onChange={(e) =>
						onChange({
							...value,
							cancellation: { allowedUntilMinutesBefore: Number(e.target.value) },
						})
					}
				/>
			</div>

			<div className='space-y-3 rounded-lg border p-3'>
				<div>
					<p className='text-sm font-medium'>Payment</p>
					<p className='text-muted-foreground text-xs'>
						Keep the default free and set a price when only matching rules should charge.
					</p>
				</div>

				<div className='min-w-0 space-y-1'>
					<Label htmlFor={`${idPrefix}-payment-mode`}>Timing</Label>
					<Select
						items={PAYMENT_MODE_ITEMS}
						onValueChange={(next) =>
							updatePayment({ mode: (next ?? 'none') as PaymentPolicy['mode'] })
						}
						value={value.payment?.mode ?? 'none'}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-payment-mode`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{PAYMENT_MODE_ITEMS.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>

				<div className='grid grid-cols-2 gap-4'>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-payment-amount`}>Price (minor currency unit)</Label>
						<Input
							id={`${idPrefix}-payment-amount`}
							min={1}
							onChange={(event) =>
								updatePayment({
									amountMinor: event.target.value ? Number(event.target.value) : undefined,
								})
							}
							placeholder='50000'
							type='number'
							value={value.payment?.amountMinor ?? ''}
						/>
					</div>
					<div className='min-w-0 space-y-1'>
						<Label htmlFor={`${idPrefix}-payment-hold`}>Unpaid hold (minutes)</Label>
						<Input
							id={`${idPrefix}-payment-hold`}
							min={1}
							onChange={(event) => updatePayment({ holdMinutes: Number(event.target.value) || 1 })}
							type='number'
							value={value.payment?.holdMinutes ?? 1}
						/>
					</div>
				</div>
			</div>
		</div>
	);
}

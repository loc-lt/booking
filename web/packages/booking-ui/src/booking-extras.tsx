import type { BookingExtra, Extra, ExtraSelection } from '@booking-core/api-client';
import { Checkbox, Input, Label } from '@booking-core/ui';

export function formatBookingMoney(amountMinor: number, currency: string) {
	const formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency });
	const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
	return formatter.format(amountMinor / 10 ** digits);
}

export function BookingExtrasPicker({
	extras,
	value,
	onChange,
}: {
	extras: Extra[];
	value: ExtraSelection[];
	onChange: (value: ExtraSelection[]) => void;
}) {
	const setQuantity = (extra: Extra, quantity: number) =>
		onChange([
			...value.filter((item) => item.extraId !== extra.id),
			...(quantity > 0 ? [{ extraId: extra.id, quantity }] : []),
		]);
	if (!extras.length) return null;
	return (
		<fieldset className='space-y-3 rounded-lg border p-3'>
			<legend className='px-1 font-medium'>Extras</legend>
			{extras.map((extra) => {
				const quantity = value.find((item) => item.extraId === extra.id)?.quantity ?? 0;
				return (
					<div key={extra.id} className='space-y-1'>
						<div className='flex items-center gap-2'>
							<Checkbox
								id={`booking-extra-${extra.id}`}
								checked={quantity > 0}
								onCheckedChange={(checked) => setQuantity(extra, checked ? 1 : 0)}
							/>
							<Label htmlFor={`booking-extra-${extra.id}`} className='flex-1'>
								{extra.name}
							</Label>
							<span className='text-sm'>
								{formatBookingMoney(extra.unitPriceMinor, extra.currency)} each
							</span>
						</div>
						{quantity > 0 && extra.maxQuantity > 1 && (
							<Input
								aria-label={`Quantity for ${extra.name}`}
								type='number'
								min={1}
								max={extra.maxQuantity}
								step={1}
								value={quantity}
								onChange={(e) => {
									const n = Number(e.target.value);
									if (Number.isInteger(n) && n >= 1 && n <= extra.maxQuantity)
										setQuantity(extra, n);
								}}
							/>
						)}
					</div>
				);
			})}
		</fieldset>
	);
}

export function BookingExtrasSummary({ extras }: { extras: BookingExtra[] }) {
	if (!extras.length) return null;
	return (
		<div className='space-y-2'>
			<p className='font-medium'>Extras</p>
			{extras.map((extra) => (
				<div key={extra.extraId} className='flex justify-between gap-3 text-sm'>
					<span>
						{extra.name} × {extra.quantity}
					</span>
					<span>{formatBookingMoney(extra.amountMinor, extra.currency)}</span>
				</div>
			))}
		</div>
	);
}

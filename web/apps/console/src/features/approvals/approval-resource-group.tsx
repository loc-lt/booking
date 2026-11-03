import type { Booking } from '@booking-core/api-client';
import { formatTimeRange } from '@booking-core/booking-ui';
import { Badge } from '@booking-core/ui';

export function ApprovalResourceGroup({
	bookings,
	label,
	onSelect,
	resourceLabelsById,
	selectedBookingId,
}: {
	bookings: Booking[];
	label: string;
	onSelect: (bookingId: string) => void;
	resourceLabelsById: Map<string, string>;
	selectedBookingId?: string;
}) {
	return (
		<div className='flex flex-col gap-2'>
			<div className='flex items-center justify-between px-1'>
				<p className='text-muted-foreground text-xs font-semibold tracking-wide uppercase'>
					{label}
				</p>
				<Badge variant='secondary'>{bookings.length}</Badge>
			</div>

			<div className='flex flex-col gap-1'>
				{bookings.map((booking) => {
					const isSelected = booking.id === selectedBookingId;
					return (
						<button
							className={`flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left text-sm transition-colors ${
								isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted border-transparent'
							}`}
							key={booking.id}
							onClick={() => onSelect(booking.id)}
							type='button'
						>
							<span className='font-medium'>
								{resourceLabelsById.get(booking.resourceId) ?? 'Resource'}
							</span>
							<span className='text-muted-foreground text-xs'>
								{formatTimeRange(booking.start, booking.end)}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}

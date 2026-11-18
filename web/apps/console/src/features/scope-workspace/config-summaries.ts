import type { AvailabilityConfig, FlowConfig } from '@booking-core/api-client';

export function availabilitySummary(config: AvailabilityConfig): string {
	const buffer = config.bufferMinutes ? `${config.bufferMinutes}-min buffer` : 'no buffer';
	return `${config.slotMinutes}-min slots · ${buffer}`;
}

export function flowSummary(config: FlowConfig): string {
	const confirmation = config.confirmation === 'instant' ? 'Instant' : 'Needs approval';
	const checkIn = config.checkIn.required ? 'check-in required' : 'no check-in';
	const payment =
		config.payment?.mode === 'upfront'
			? 'pay before review'
			: config.payment?.mode === 'confirm'
				? 'pay after approval'
				: config.payment?.mode === 'complete'
					? 'pay before completion'
					: config.payment?.amountMinor
						? 'conditional payment ready'
						: 'free';
	return `${confirmation} · ${checkIn} · ${payment}`;
}

export function fieldsSummary(count: number): string {
	return count === 1 ? '1 field' : `${count} fields`;
}

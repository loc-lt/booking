import type { Booking, ResourceType } from '@booking-core/api-client';

export interface ApprovalGroup {
	resourceTypeId: string;
	label: string;
	bookings: Booking[];
}

export interface ApprovalSiteGroup {
	siteId: string;
	label: string;
	resourceTypes: ApprovalGroup[];
}

export function groupBookingsBySite(
	bookings: readonly Booking[],
	siteLabelsById: ReadonlyMap<string, string>,
	resourceTypesById: ReadonlyMap<string, ResourceType>,
): ApprovalSiteGroup[] {
	const bookingsBySite = new Map<string, Booking[]>();
	for (const booking of bookings) {
		const group = bookingsBySite.get(booking.siteId) ?? [];
		group.push(booking);
		bookingsBySite.set(booking.siteId, group);
	}

	return [...bookingsBySite.entries()]
		.map(([siteId, siteBookings]) => ({
			siteId,
			label: siteLabelsById.get(siteId) ?? 'Other site',
			resourceTypes: groupBookingsByResourceType(siteBookings, resourceTypesById),
		}))
		.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Groups bookings by resource type, sorted by the type's label — falls back
 * to "Other" for a booking whose resource type isn't in `resourceTypesById`.
 */
export function groupBookingsByResourceType(
	bookings: readonly Booking[],
	resourceTypesById: ReadonlyMap<string, ResourceType>,
): ApprovalGroup[] {
	const bookingsByType = new Map<string, Booking[]>();
	for (const booking of bookings) {
		const group = bookingsByType.get(booking.resourceTypeId) ?? [];
		group.push(booking);
		bookingsByType.set(booking.resourceTypeId, group);
	}

	return [...bookingsByType.entries()]
		.map(([resourceTypeId, groupBookings]) => ({
			resourceTypeId,
			label: resourceTypesById.get(resourceTypeId)?.label ?? 'Other',
			bookings: groupBookings,
		}))
		.sort((a, b) => a.label.localeCompare(b.label));
}

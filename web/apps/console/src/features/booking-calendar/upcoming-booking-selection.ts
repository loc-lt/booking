import type { Resource, ResourceType, UpcomingBookingSummary } from '@booking-core/api-client';

export interface UpcomingBookingBadges {
	resourceTypes: ReadonlyMap<string, number>;
	resources: ReadonlyMap<string, number>;
}

export interface ClosestUpcomingBookingSelection {
	bookingStart: string;
	resourceId: string;
	referenceDate: string;
}

export function buildUpcomingBookingBadges(
	resourceTypes: readonly ResourceType[],
	resources: readonly Resource[],
	summary: UpcomingBookingSummary | undefined,
): UpcomingBookingBadges {
	const resourceCounts = new Map(resources.map((resource) => [resource.id, 0]));
	for (const item of summary?.resources ?? []) {
		if (resourceCounts.has(item.resourceId)) {
			resourceCounts.set(item.resourceId, item.upcomingBookingCount);
		}
	}

	const typeCounts = new Map(resourceTypes.map((resourceType) => [resourceType.id, 0]));
	for (const resource of resources) {
		typeCounts.set(
			resource.resourceTypeId,
			(typeCounts.get(resource.resourceTypeId) ?? 0) + (resourceCounts.get(resource.id) ?? 0),
		);
	}

	return { resourceTypes: typeCounts, resources: resourceCounts };
}

export function closestUpcomingBookingSelection(
	resources: readonly Resource[],
	summary: UpcomingBookingSummary | undefined,
): ClosestUpcomingBookingSelection | undefined {
	const knownIds = new Set(resources.map((resource) => resource.id));
	let closest:
		| (ClosestUpcomingBookingSelection & {
				startsAt: number;
		  })
		| undefined;
	for (const item of summary?.resources ?? []) {
		if (!knownIds.has(item.resourceId)) continue;
		const startsAt = new Date(item.nextBookingStart).getTime();
		if (!Number.isFinite(startsAt)) continue;
		if (!closest || startsAt < closest.startsAt) {
			closest = {
				bookingStart: item.nextBookingStart,
				referenceDate: item.nextBookingStart.slice(0, 10),
				resourceId: item.resourceId,
				startsAt,
			};
		}
	}
	if (!closest) return undefined;
	return {
		bookingStart: closest.bookingStart,
		referenceDate: closest.referenceDate,
		resourceId: closest.resourceId,
	};
}

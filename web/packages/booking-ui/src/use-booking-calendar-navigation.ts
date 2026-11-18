import { useEffect, useRef, useState } from 'react';
import {
	type CalendarViewMode,
	getVisibleDays,
	navigateCalendar,
	toDateKey,
	toLocalDate,
} from './calendar-navigation';
import { useBookingCalendarData } from './use-booking-calendar-data';

export interface UseBookingCalendarNavigationOptions {
	/** Fired on every resource change, view-mode change, or Month-grid day drill-in — clear any open selection/panel here. */
	onNavigate?: () => void;
	/** Calendar screens with an explicit hierarchy can wait for a deliberate or summary-driven selection. */
	autoSelectFirstResource?: boolean;
	/** Applies the status-visibility policy for the consuming calendar. */
	audience?: 'console' | 'member';
	/**
	 * The currently selected resource type, for screens with a type picker
	 * above their resource picker. Scopes resource auto-selection to this type, so picking a type
	 * always lands on one of *its* resources (or none, if it has none)
	 * instead of leaving a resource from the previously selected type still
	 * selected — see the bug this fixes below.
	 */
	resourceTypeId?: string;
	/** Limits resources to one site without changing the tenant-wide resource-type model. */
	siteId?: string;
}

/**
 * Which resource id *should* be selected, given the current resource list,
 * the current selection and (for a screen with a type picker) the currently
 * selected type. Pure so it's directly testable — see
 * `use-booking-calendar-navigation.test.ts`.
 *
 * Without `resourceTypeId`, this is just "keep what's selected, or the
 * list's first resource if nothing is" (for a caller with no type picker).
 * With it, a selection that no longer belongs to the selected type (because
 * the type picker just changed) is replaced by that type's first resource
 * instead of being kept — otherwise the grid goes on showing a stale
 * resource's bookings under the new type's slot/buffer config. That's a real
 * bug a user hit: picking "Sports court" rendered a 15-minute buffer zone
 * around a phone booth's bookings, because the resource selection never
 * actually changed to a court.
 */
export function resolveSelectedResourceId(
	resources: { id: string; resourceTypeId: string }[],
	selectedResourceId: string | undefined,
	resourceTypeId: string | undefined,
): string | undefined {
	if (resourceTypeId === undefined) {
		return selectedResourceId ?? resources[0]?.id;
	}
	const current = resources.find((resource) => resource.id === selectedResourceId);
	if (current?.resourceTypeId === resourceTypeId) return selectedResourceId;
	return resources.find((resource) => resource.resourceTypeId === resourceTypeId)?.id;
}

/**
 * The resource/date/view-mode state and navigation behind every booking
 * calendar screen (console's and member's) and the data it drives — the
 * console/member pages differ only in what they let you *do* with a
 * selected booking or range, not in how you get to one.
 */
export function useBookingCalendarNavigation(options: UseBookingCalendarNavigationOptions = {}) {
	const {
		onNavigate,
		resourceTypeId,
		autoSelectFirstResource = true,
		audience = 'member',
		siteId,
	} = options;
	const [selectedResourceId, setSelectedResourceId] = useState<string>();
	const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
	const [referenceDate, setReferenceDate] = useState(() => toDateKey(new Date()));
	const previousSiteId = useRef(siteId);

	const data = useBookingCalendarData(selectedResourceId, referenceDate, viewMode, {
		audience,
		siteId,
	});
	const { resources } = data;

	useEffect(() => {
		if (previousSiteId.current === siteId) return;
		previousSiteId.current = siteId;
		setSelectedResourceId(undefined);
		onNavigate?.();
	}, [onNavigate, siteId]);

	useEffect(() => {
		if (!autoSelectFirstResource && selectedResourceId === undefined) return;
		const next = resolveSelectedResourceId(resources, selectedResourceId, resourceTypeId);
		if (next === selectedResourceId) return;
		setSelectedResourceId(next);
		// Not fired on the very first auto-select (nothing to clear yet) —
		// only when a type change actually swaps out the selected resource.
		if (selectedResourceId !== undefined) onNavigate?.();
	}, [autoSelectFirstResource, resourceTypeId, resources, selectedResourceId, onNavigate]);

	const visibleDays = getVisibleDays(referenceDate, viewMode);
	const toolbarTitle = toLocalDate(referenceDate).toLocaleDateString(undefined, {
		month: 'long',
		year: 'numeric',
	});

	const handleResourceChange = (resourceId: string) => {
		setSelectedResourceId(resourceId);
		onNavigate?.();
	};

	const handleViewModeChange = (mode: CalendarViewMode) => {
		setViewMode(mode);
		onNavigate?.();
	};

	// Clicking a date in the Month grid drills into that single day, so the
	// user lands straight on a focused Day-view grid — same reasoning as
	// clicking a date number in Google Calendar/Outlook.
	const handleSelectDay = (day: string) => {
		setViewMode('day');
		setReferenceDate(day);
		onNavigate?.();
	};

	const handleNavigate = (direction: 1 | -1) => {
		setReferenceDate((current) => navigateCalendar(current, viewMode, direction));
	};

	const handleToday = () => setReferenceDate(toDateKey(new Date()));

	return {
		...data,
		selectedResourceId,
		viewMode,
		referenceDate,
		setReferenceDate,
		visibleDays,
		toolbarTitle,
		handleResourceChange,
		handleViewModeChange,
		handleSelectDay,
		handleNavigate,
		handleToday,
	};
}

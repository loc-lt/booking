import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@booking-core/ui';

const FALLBACK_TIMEZONES = [
	'Asia/Ho_Chi_Minh',
	'Asia/Bangkok',
	'Asia/Singapore',
	'Asia/Tokyo',
	'Europe/London',
	'America/New_York',
	'America/Los_Angeles',
	'UTC',
];

function timezoneOptions() {
	const intl = Intl as typeof Intl & {
		supportedValuesOf?: (key: 'timeZone') => string[];
	};
	const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const supported = intl.supportedValuesOf?.('timeZone') ?? [];

	return [...new Set([...supported, ...FALLBACK_TIMEZONES, localTimezone].filter(Boolean))].sort();
}

const TIMEZONE_OPTIONS = timezoneOptions();

export function TimezoneSelect({
	disabled,
	id,
	onValueChange,
	value,
}: {
	disabled?: boolean;
	id?: string;
	onValueChange: (value: string) => void;
	value: string;
}) {
	return (
		<Select
			disabled={disabled}
			onValueChange={(nextValue) => nextValue && onValueChange(nextValue)}
			value={value}
		>
			<SelectTrigger className='w-full' id={id}>
				<SelectValue placeholder='Select a timezone' />
			</SelectTrigger>
			<SelectContent align='start' alignItemWithTrigger={false} className='max-h-72' side='bottom'>
				{TIMEZONE_OPTIONS.map((timezone) => (
					<SelectItem key={timezone} value={timezone}>
						{timezone}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

import {
	Button,
	Checkbox,
	Icon,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useRef, useState } from 'react';
import {
	CLAUSE_TYPE_LABELS,
	type ClauseTypeId,
	clauseTypeIdFor,
	defaultClauseFor,
	GROUP_CLAUSE_MODE_LABELS,
	type GroupClauseMode,
	KNOWN_MEMBER_GROUPS,
	NUMERIC_OPERATOR_LABELS,
	type NumericOperator,
	type RuleConditionClause,
	STARTS_CLAUSE_MODE_LABELS,
	type StartsClauseMode,
	TIME_UNIT_LABELS,
	type TimeUnit,
} from './condition';

const CLAUSE_TYPE_ITEMS = (Object.keys(CLAUSE_TYPE_LABELS) as ClauseTypeId[]).map((typeId) => ({
	value: typeId,
	label: CLAUSE_TYPE_LABELS[typeId],
}));

const OPERATOR_ITEMS = (Object.keys(NUMERIC_OPERATOR_LABELS) as NumericOperator[]).map(
	(operator) => ({
		value: operator,
		label: NUMERIC_OPERATOR_LABELS[operator],
	}),
);

const GROUP_MODE_ITEMS = (Object.keys(GROUP_CLAUSE_MODE_LABELS) as GroupClauseMode[]).map(
	(mode) => ({
		value: mode,
		label: GROUP_CLAUSE_MODE_LABELS[mode],
	}),
);

const STARTS_MODE_ITEMS = (Object.keys(STARTS_CLAUSE_MODE_LABELS) as StartsClauseMode[]).map(
	(mode) => ({
		value: mode,
		label: STARTS_CLAUSE_MODE_LABELS[mode],
	}),
);

const TIME_UNIT_ITEMS = (Object.keys(TIME_UNIT_LABELS) as TimeUnit[]).map((unit) => ({
	value: unit,
	label: TIME_UNIT_LABELS[unit],
}));

/**
 * One clause's own fields — the part that varies by `ClauseTypeId`. Each
 * field wrapper stretches to the shared grid row's height and bottom-justifies
 * its own label+control internally — some controls (e.g. a `Select`'s hidden
 * sync input) report a taller natural height than a plain `Input`, and without
 * this every row's labels would land at slightly different heights depending
 * on which control a clause happens to use.
 */
function ClauseValueFields({
	clause,
	idPrefix,
	onChange,
}: {
	clause: RuleConditionClause;
	idPrefix: string;
	onChange: (next: RuleConditionClause) => void;
}) {
	if (clause.kind === 'group') {
		return (
			<>
				<div className='flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-mode`}>Mode</Label>
					<Select
						items={GROUP_MODE_ITEMS}
						value={clause.mode}
						onValueChange={(next) =>
							onChange({ ...clause, mode: (next ?? 'is') as GroupClauseMode })
						}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-mode`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{GROUP_MODE_ITEMS.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className='col-span-2 flex min-w-0 flex-col justify-end gap-1'>
					<Label>Groups</Label>
					<div className='flex h-8 flex-wrap items-center gap-3'>
						{KNOWN_MEMBER_GROUPS.map((group) => (
							<div className='flex items-center gap-1.5' key={group}>
								<Checkbox
									checked={clause.groups.includes(group)}
									id={`${idPrefix}-group-${group}`}
									onCheckedChange={(checked) =>
										onChange({
											...clause,
											groups: checked
												? [...clause.groups, group]
												: clause.groups.filter((g) => g !== group),
										})
									}
								/>
								<Label htmlFor={`${idPrefix}-group-${group}`}>{group}</Label>
							</div>
						))}
					</div>
				</div>
			</>
		);
	}

	if (clause.kind === 'numeric') {
		return (
			<>
				<div className='flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-operator`}>Is</Label>
					<Select
						items={OPERATOR_ITEMS}
						value={clause.operator}
						onValueChange={(next) =>
							onChange({ ...clause, operator: (next ?? '>') as NumericOperator })
						}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-operator`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{OPERATOR_ITEMS.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className='col-span-2 flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-value`}>Value</Label>
					<Input
						id={`${idPrefix}-value`}
						onChange={(e) => onChange({ ...clause, value: e.target.value })}
						placeholder='120'
						type='number'
						value={clause.value}
					/>
				</div>
			</>
		);
	}

	if (clause.kind === 'starts') {
		return (
			<>
				<div className='flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-mode`}>Mode</Label>
					<Select
						items={STARTS_MODE_ITEMS}
						value={clause.mode}
						onValueChange={(next) =>
							onChange({ ...clause, mode: (next ?? 'within') as StartsClauseMode })
						}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-mode`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{STARTS_MODE_ITEMS.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className='flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-amount`}>Amount</Label>
					<Input
						id={`${idPrefix}-amount`}
						min={0}
						onChange={(e) => onChange({ ...clause, amount: e.target.value })}
						placeholder='60'
						type='number'
						value={clause.amount}
					/>
				</div>
				<div className='flex min-w-0 flex-col justify-end gap-1'>
					<Label htmlFor={`${idPrefix}-unit`}>Unit</Label>
					<Select
						items={TIME_UNIT_ITEMS}
						value={clause.unit}
						onValueChange={(next) => onChange({ ...clause, unit: (next ?? 'minutes') as TimeUnit })}
					>
						<SelectTrigger className='w-full' id={`${idPrefix}-unit`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{TIME_UNIT_ITEMS.map((item) => (
								<SelectItem key={item.value} value={item.value}>
									{item.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</>
		);
	}

	return (
		<>
			<div className='flex min-w-0 flex-col justify-end gap-1'>
				<Label htmlFor={`${idPrefix}-max-count`}>Max allowed</Label>
				<Input
					id={`${idPrefix}-max-count`}
					min={1}
					onChange={(e) => onChange({ ...clause, maxCount: e.target.value })}
					placeholder='3'
					type='number'
					value={clause.maxCount}
				/>
			</div>
			<div className='col-span-2 flex min-w-0 flex-col justify-end gap-1'>
				<Label htmlFor={`${idPrefix}-window-days`}>In the next (days)</Label>
				<Input
					id={`${idPrefix}-window-days`}
					min={1}
					onChange={(e) => onChange({ ...clause, windowDays: e.target.value })}
					placeholder='7'
					type='number'
					value={clause.windowDays}
				/>
			</div>
		</>
	);
}

/**
 * One clause's cells, placed directly into the shared grid `RuleConditionFields`
 * declares (not a grid of its own) — pinning Type to column 1 and Remove to
 * column 5 regardless of how many value fields a clause kind has in between
 * is what keeps every row's columns aligned with every other row's, even when
 * one clause has 2 fields and the next has 3.
 */
function ClauseRow({
	clause,
	idPrefix,
	onChange,
	onRemove,
}: {
	clause: RuleConditionClause;
	idPrefix: string;
	onChange: (next: RuleConditionClause) => void;
	onRemove: () => void;
}) {
	return (
		<>
			<div className='col-start-1 flex min-w-0 flex-col justify-end gap-1'>
				<Label htmlFor={`${idPrefix}-type`}>Type</Label>
				<Select
					items={CLAUSE_TYPE_ITEMS}
					value={clauseTypeIdFor(clause)}
					onValueChange={(next) => onChange(defaultClauseFor((next ?? 'group') as ClauseTypeId))}
				>
					<SelectTrigger className='w-full' id={`${idPrefix}-type`}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{CLAUSE_TYPE_ITEMS.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<ClauseValueFields clause={clause} idPrefix={idPrefix} onChange={onChange} />

			<Button
				aria-label='Remove condition'
				className='col-start-5 self-end'
				onClick={onRemove}
				size='icon'
				type='button'
				variant='ghost'
			>
				<Icon name='Trash' />
			</Button>
		</>
	);
}

/**
 * Builds a rule's condition as an AND of clauses over the fixed evaluation
 * context (docs/domain/rules.md). Not the general visual rule builder
 * planned for after December — a small, fixed set of clause types this
 * console both authors and can read back.
 */
export function RuleConditionFields({
	value,
	onChange,
	idPrefix,
}: {
	value: RuleConditionClause[];
	onChange: (next: RuleConditionClause[]) => void;
	idPrefix: string;
}) {
	// Clauses have no id of their own — this console assigns one locally so a
	// removed row doesn't shift the identity (and the focused input) of the
	// rows after it.
	const nextClauseId = useRef(value.length);
	const [clauseIds, setClauseIds] = useState<number[]>(() => value.map((_, i) => i));

	function updateClause(index: number, next: RuleConditionClause) {
		onChange(value.map((clause, i) => (i === index ? next : clause)));
	}

	function addClause() {
		setClauseIds([...clauseIds, nextClauseId.current++]);
		onChange([...value, defaultClauseFor('group')]);
	}

	function removeClause(index: number) {
		setClauseIds(clauseIds.filter((_, i) => i !== index));
		onChange(value.filter((_, i) => i !== index));
	}

	return (
		<div className='space-y-3'>
			<div className='flex items-center justify-between'>
				<p className='text-sm font-medium'>Condition</p>
				<Button type='button' size='sm' variant='outline' onClick={addClause}>
					<Icon name='Plus' />
					Add condition
				</Button>
			</div>

			{value.length === 0 && (
				<p className='text-muted-foreground text-sm'>No condition — this rule always applies.</p>
			)}

			{value.length > 0 && (
				<div className='grid grid-cols-[14rem_repeat(3,1fr)_2rem] gap-3'>
					{value.map((clause, index) => (
						<ClauseRow
							clause={clause}
							idPrefix={`${idPrefix}-condition-${index}`}
							key={clauseIds[index]}
							onChange={(next) => updateClause(index, next)}
							onRemove={() => removeClause(index)}
						/>
					))}
				</div>
			)}
		</div>
	);
}

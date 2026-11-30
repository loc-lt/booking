import {
	type BulkResourceActionRequest,
	type BulkResourceActionResult,
	getGetResourceQueryKey,
	getListResourcesQueryKey,
	getListResourcesQueryOptions,
	getSearchAvailabilityQueryKey,
	type Resource,
	useAllPages,
	useBulkResourceAction,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Badge,
	Button,
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
	Checkbox,
	DataTable,
	type DataTableColumn,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Icon,
	Label,
	RefreshButton,
	Search,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { EditorAction } from '../../components/editor-action';
import { assignmentData, FormAssignmentSelect } from '../forms/form-assignment';
import { runResourceBatches } from './run-resource-batches';

type Action = BulkResourceActionRequest['action'];
const statuses = [
	{ value: 'all', label: 'All statuses' },
	{ value: 'active', label: 'Active' },
	{ value: 'inactive', label: 'Inactive' },
	{ value: 'maintenance', label: 'Maintenance' },
];
const completedLabel = {
	activate: 'activated',
	deactivate: 'deactivated',
	delete: 'deleted',
	assign_form: 'assigned',
};

export function ResourceListCard({
	resourceTypeId,
	resourceTypeName,
	siteId,
	siteName,
	onAdd,
	onOpen,
}: {
	resourceTypeId: string;
	resourceTypeName: string;
	siteId: string;
	siteName: string;
	onAdd: () => void;
	onOpen: (resource: Resource) => void;
}) {
	const queryClient = useQueryClient();
	const feed = useAllPages((cursor) =>
		getListResourcesQueryOptions({ resourceTypeId, siteId, limit: 100, cursor }),
	);
	const mutation = useBulkResourceAction();
	const [search, setSearch] = useState('');
	const [status, setStatus] = useState('all');
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(20);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [confirm, setConfirm] = useState<Resource[] | null>(null);
	const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
	const [report, setReport] = useState<{
		action: Action;
		results: BulkResourceActionResult[];
		names: Map<string, string>;
	} | null>(null);
	const [assigning, setAssigning] = useState(false);
	const [formChoice, setFormChoice] = useState('inherit');
	const running = useRef(false);
	const busy = progress !== null;
	const resources = useMemo(
		() =>
			[...new Map(feed.items.map((row) => [row.id, row])).values()].sort((a, b) =>
				a.label.localeCompare(b.label),
			),
		[feed.items],
	);
	const filtered = resources.filter(
		(row) =>
			(status === 'all' || row.status === status) &&
			row.label.toLowerCase().includes(search.toLowerCase()),
	);
	const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
	const currentPage = Math.min(page, totalPages);
	const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
	const selection = filtered.filter((row) => selected.has(row.id));
	const selectedOnPage = rows.filter((row) => selected.has(row.id)).length;
	const ready = feed.isComplete && !feed.isPending && !feed.errorCode;
	const failures = report?.results.filter((result) => result.outcome === 'failed') ?? [];
	const updated = report?.results.filter((result) => result.outcome === 'updated').length ?? 0;
	const unchanged = report?.results.filter((result) => result.outcome === 'unchanged').length ?? 0;

	function filterChanged() {
		setSelected(new Set());
		setPage(1);
	}
	function selectRows(ids: string[], checked: boolean) {
		setSelected((previous) => {
			const next = new Set(previous);
			for (const id of ids) {
				if (checked) next.add(id);
				else next.delete(id);
			}
			return next;
		});
	}
	async function run(action: Action, targets: Resource[]) {
		if (running.current || !targets.length) return;
		running.current = true;
		setConfirm(null);
		setAssigning(false);
		setReport(null);
		setProgress({ completed: 0, total: targets.length });
		try {
			const results = await runResourceBatches(
				action,
				targets.map((row) => row.id),
				(data) =>
					mutation.mutateAsync({
						data: action === 'assign_form' ? { ...data, ...assignmentData(formChoice) } : data,
					}),
				(completed) => setProgress({ completed, total: targets.length }),
			);
			setReport({ action, results, names: new Map(targets.map((row) => [row.id, row.label])) });
			setSelected(
				new Set(
					results
						.filter((result) => result.outcome === 'failed')
						.map((result) => result.resourceId),
				),
			);
			trackEvent('resources_bulk_action_completed', {
				action,
				resourceTypeId,
				siteId,
				selectedCount: targets.length,
				failedCount: results.filter((row) => row.outcome === 'failed').length,
			});
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() }),
				queryClient.invalidateQueries({ queryKey: getSearchAvailabilityQueryKey() }),
				...targets.map((row) =>
					queryClient.invalidateQueries({ queryKey: getGetResourceQueryKey(row.id) }),
				),
			]);
		} finally {
			running.current = false;
			setProgress(null);
		}
	}
	const columns: DataTableColumn<Resource>[] = [
		{
			id: 'select',
			header: (
				<Checkbox
					aria-label='Select this page'
					disabled={busy || !ready || rows.length === 0}
					checked={rows.length > 0 && selectedOnPage === rows.length}
					indeterminate={selectedOnPage > 0 && selectedOnPage < rows.length}
					onCheckedChange={(checked) =>
						selectRows(
							rows.map((row) => row.id),
							checked,
						)
					}
				/>
			),
			cell: (row) => (
				<Checkbox
					aria-label={`Select ${row.label}`}
					disabled={busy || !ready}
					checked={selected.has(row.id)}
					onCheckedChange={(checked) => selectRows([row.id], checked)}
				/>
			),
			className: 'w-10',
		},
		{
			id: 'name',
			header: 'Name',
			cell: (row) => (
				<button
					type='button'
					disabled={busy}
					className='text-left font-medium underline-offset-4 hover:underline disabled:opacity-50'
					onClick={() => onOpen(row)}
				>
					{row.label}
				</button>
			),
		},
		{
			id: 'status',
			header: 'Status',
			cell: (row) => (
				<Badge variant={row.status === 'active' ? 'secondary' : 'outline'}>
					{row.status === 'active'
						? 'Active'
						: row.status === 'inactive'
							? 'Inactive'
							: 'Maintenance'}
				</Badge>
			),
		},
		{ id: 'capacity', header: 'Capacity', cell: (row) => row.capacity ?? 1 },
		{
			id: 'active',
			header: 'Active',
			align: 'right',
			cell: (row) => (
				<Switch
					aria-label={`Active for ${row.label}`}
					disabled={busy || !ready}
					checked={row.status === 'active'}
					onCheckedChange={(checked) => {
						void run(checked ? 'activate' : 'deactivate', [row]);
					}}
				/>
			),
		},
	];
	return (
		<Card>
			<CardHeader className='flex flex-wrap items-center justify-between gap-3'>
				<div className='space-y-1'>
					<CardTitle>Resources</CardTitle>
					<CardDescription>
						{resourceTypeName} at {siteName} · {resources.length} resources
					</CardDescription>
				</div>
				<CardAction className='flex items-center gap-2'>
					<RefreshButton
						disabled={busy || feed.isPending}
						showLabel={false}
						label='Refresh resources'
						onClick={() => {
							void queryClient.invalidateQueries({ queryKey: getListResourcesQueryKey() });
						}}
					/>
					<EditorAction action='add' subject='resource' disabled={busy} onClick={onAdd} />
				</CardAction>
			</CardHeader>
			<CardContent className='space-y-4'>
				<div className='flex flex-wrap items-end gap-3'>
					<div className='flex min-w-48 flex-1 flex-col gap-1'>
						<Label htmlFor='resource-list-search'>Search</Label>
						<Search
							id='resource-list-search'
							value={search}
							disabled={busy}
							debounceDuration={0}
							placeholder='Search this resource list'
							onValueChange={(value) => {
								setSearch(value);
								filterChanged();
							}}
						/>
					</div>
					<div className='flex min-w-40 flex-col gap-1'>
						<Label htmlFor='resource-list-status'>Status</Label>
						<Select
							items={statuses}
							value={status}
							disabled={busy}
							onValueChange={(value) => {
								if (value) {
									setStatus(value);
									filterChanged();
								}
							}}
						>
							<SelectTrigger id='resource-list-status' className='w-full'>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{statuses.map((option) => (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</div>
				<div className='bg-muted/40 space-y-3 rounded-lg border p-3'>
					<div className='flex flex-wrap items-center gap-2'>
						<span className='mr-auto text-sm font-medium'>{selection.length} selected</span>
						<Button
							type='button'
							size='sm'
							variant='outline'
							disabled={busy || !ready || !filtered.length || selection.length === filtered.length}
							onClick={() => setSelected(new Set(filtered.map((row) => row.id)))}
						>
							<Icon name='Check' />
							Select all {filtered.length} matching
						</Button>
						<Button
							type='button'
							size='sm'
							variant='ghost'
							disabled={busy || !selection.length}
							onClick={() => setSelected(new Set())}
						>
							<Icon name='X' />
							Clear
						</Button>
					</div>
					<div className='flex flex-wrap items-center justify-end gap-2'>
						<Button
							type='button'
							size='sm'
							variant='outline'
							disabled={busy || !ready || !selection.length}
							onClick={() => {
								void run('activate', selection);
							}}
						>
							<Icon name='Check' />
							Activate
						</Button>
						<Button
							type='button'
							size='sm'
							variant='outline'
							disabled={busy || !ready || !selection.length}
							onClick={() => {
								void run('deactivate', selection);
							}}
						>
							<Icon name='Ban' />
							Deactivate
						</Button>
						<Button
							size='sm'
							variant='outline'
							disabled={busy || !ready || !selection.length}
							onClick={() => setAssigning(true)}
						>
							Assign form
						</Button>
						<Button
							type='button'
							size='sm'
							variant='destructive'
							disabled={busy || !ready || !selection.length}
							onClick={() => setConfirm(selection)}
						>
							<Icon name='Trash' />
							Delete selected
						</Button>
					</div>
				</div>
				<p className='text-muted-foreground text-xs'>
					Selection applies to this type and site, across pages. Changing a filter clears selection.
					Deactivating keeps existing bookings.
				</p>
				{progress && (
					<p role='status' className='text-sm'>
						Processing {progress.completed} of {progress.total} resources…
					</p>
				)}
				{report && (
					<div className='space-y-2 rounded-lg border p-3'>
						<p role='status' className='text-sm'>
							{updated} {completedLabel[report.action]}
							{unchanged ? ` · ${unchanged} already in that state` : ''}
							{failures.length
								? ` · ${failures.length} ${failures.length === 1 ? 'needs' : 'need'} attention`
								: ''}
							.
						</p>
						{failures.length > 0 && (
							<>
								<p className='text-muted-foreground text-sm'>
									Resources needing attention remain selected where available. Resolve the reasons
									below, then retry.
								</p>
								<ul
									className='max-h-48 overflow-auto text-sm'
									aria-label='Resources needing attention'
								>
									{failures.map((result) => (
										<li key={result.resourceId} className='py-1'>
											<span className='font-medium'>
												{report.names.get(result.resourceId) ?? result.resourceId}
											</span>
											: {result.message ?? 'Could not complete this action.'}
										</li>
									))}
								</ul>
							</>
						)}
					</div>
				)}
				{feed.errorCode && (
					<p role='alert'>Could not load all resources. Use Refresh resources to retry.</p>
				)}
				{!feed.isPending && !feed.isComplete && !feed.errorCode && (
					<p role='alert'>
						This list reached its loading limit. Bulk actions are disabled because not all resources
						are loaded.
					</p>
				)}
				<DataTable
					columns={columns}
					data={rows}
					emptyLabel={
						search || status !== 'all'
							? 'No resources match these filters.'
							: 'No resources yet. Add the first one.'
					}
					getRowId={(row) => row.id}
					isLoading={feed.isPending}
					getRowClassName={(row) => (selected.has(row.id) ? 'bg-muted/50' : '')}
					pagination={{
						currentPage,
						pageSize,
						totalItems: filtered.length,
						totalPages,
						onPageChange: (next) => {
							if (!busy) setPage(next);
						},
						onPageSizeChange: (next) => {
							if (!busy) {
								setPageSize(next);
								setPage(1);
							}
						},
						pageLabel: (current, total) => `Page ${current} of ${total}`,
						pageSizeLabel: 'Rows per page',
						firstLabel: 'First page',
						lastLabel: 'Last page',
						nextLabel: 'Next page',
						previousLabel: 'Previous page',
						goToPageLabel: 'Go to page',
					}}
				/>
				<Dialog open={assigning} onOpenChange={setAssigning}>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Assign form to {selection.length} resources</DialogTitle>
							<DialogDescription>
								Update the selected resources at this site. Existing booking answers are preserved.
							</DialogDescription>
						</DialogHeader>
						<FormAssignmentSelect value={formChoice} onChange={setFormChoice} />
						<DialogFooter>
							<Button variant='outline' onClick={() => setAssigning(false)}>
								Cancel
							</Button>
							<Button onClick={() => void run('assign_form', selection)}>Apply assignment</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
				<Dialog
					open={confirm !== null}
					onOpenChange={(open) => {
						if (!open) setConfirm(null);
					}}
				>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>Delete {confirm?.length ?? 0} resources?</DialogTitle>
							<DialogDescription>
								Delete the selected {resourceTypeName} resources at {siteName}? Booking history is
								preserved. This cannot be undone here.
							</DialogDescription>
						</DialogHeader>
						<p className='text-muted-foreground text-sm'>
							Resources with upcoming or running bookings or equipment-service links will be kept.
							You’ll see which resources were deleted and why others could not be deleted.
						</p>
						<DialogFooter>
							<Button type='button' variant='outline' onClick={() => setConfirm(null)}>
								<Icon name='X' />
								Cancel
							</Button>
							<Button
								type='button'
								variant='destructive'
								onClick={() => {
									if (confirm) void run('delete', confirm);
								}}
							>
								<Icon name='Trash' />
								Delete {confirm?.length ?? 0} resources
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</CardContent>
		</Card>
	);
}

import {
	type BookingForm,
	getListBookingFormsQueryOptions,
	useAllPages,
	useDeleteBookingForm,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	Badge,
	Button,
	Card,
	CardContent,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Icon,
	Label,
	Search,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { EditorAction } from '../../components/editor-action';
import { ManagementLink } from '../../components/management-link';
import { FormEditor, formError } from './form-editor';

const STATUSES = [
	{ value: 'all', label: 'All statuses' },
	{ value: 'published', label: 'Published' },
	{ value: 'changes', label: 'Unpublished changes' },
	{ value: 'draft', label: 'Drafts' },
];
export function formStatus(form: BookingForm) {
	return !form.publishedVersion ? 'draft' : form.hasUnpublishedChanges ? 'changes' : 'published';
}
export function FormsPage() {
	const client = useQueryClient();
	const feed = useAllPages((cursor) => getListBookingFormsQueryOptions({ limit: 100, cursor }));
	const deletion = useDeleteBookingForm();
	const [search, setSearch] = useState('');
	const [status, setStatus] = useState('all');
	const [editor, setEditor] = useState<{ form?: BookingForm; duplicate?: boolean } | null>(null);
	const [deleting, setDeleting] = useState<BookingForm | null>(null);
	const [error, setError] = useState('');
	useEffect(() => {
		trackEvent('booking_forms_viewed');
	}, []);
	const filtered = feed.items
		.filter(
			(f) =>
				(status === 'all' || formStatus(f) === status) &&
				`${f.name} ${f.description ?? ''}`.toLowerCase().includes(search.toLowerCase()),
		)
		.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
	async function remove() {
		if (!deleting) return;
		setError('');
		try {
			await deletion.mutateAsync({ formId: deleting.id });
			trackEvent('booking_form_deleted', { formId: deleting.id });
			setDeleting(null);
			await client.invalidateQueries();
		} catch (e) {
			setError(formError(e));
		}
	}
	if (editor)
		return (
			<FormEditor
				initial={editor.form}
				duplicate={editor.duplicate}
				onClose={() => setEditor(null)}
			/>
		);
	return (
		<div className='mx-auto flex max-w-6xl flex-col gap-6'>
			<div className='flex flex-wrap items-center justify-between gap-4'>
				<div className='space-y-1'>
					<h1 className='text-xl font-semibold'>Forms</h1>
					<p className='text-muted-foreground text-sm'>
						Create once, reuse across resources. Publish a form, then assign it in resource or
						resource-type settings.
					</p>
				</div>
				<div className='flex flex-wrap items-center gap-4'>
					<ManagementLink to='/resource-types' />
					<EditorAction action='add' subject='form' onClick={() => setEditor({})} />
				</div>
			</div>
			<div className='flex flex-wrap items-end gap-3'>
				<div className='flex min-w-48 flex-1 flex-col gap-1.5'>
					<Label htmlFor='forms-search'>Search</Label>
					<Search
						id='forms-search'
						placeholder='Search forms by name or description'
						value={search}
						onValueChange={setSearch}
					/>
				</div>
				<div className='flex w-52 flex-col gap-1.5'>
					<Label htmlFor='forms-status'>Status</Label>
					<Select
						value={status}
						items={STATUSES}
						onValueChange={(value) => {
							if (value) setStatus(value);
						}}
					>
						<SelectTrigger id='forms-status' className='w-full'>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{STATUSES.map((option) => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</div>
			{feed.isPending && <p>Loading forms…</p>}
			{(feed.errorCode || (!feed.isPending && !feed.isComplete)) && (
				<div role='alert' className='flex items-center gap-3'>
					Could not load all forms.
					<Button variant='outline' onClick={() => void client.invalidateQueries()}>
						<Icon name='RefreshCw' />
						Retry
					</Button>
				</div>
			)}
			{!feed.isPending && feed.isComplete && (
				<p className='text-muted-foreground text-sm'>
					{filtered.length} {filtered.length === 1 ? 'form' : 'forms'} · Recently updated first
				</p>
			)}
			{!feed.isPending && feed.isComplete && !filtered.length && (
				<Card>
					<CardContent className='space-y-3 py-10 text-center'>
						<Icon name='ClipboardList' className='text-muted-foreground mx-auto size-8' />
						<h2 className='font-medium'>
							{feed.items.length ? 'No matching forms' : 'Your first form starts here'}
						</h2>
						<p className='text-muted-foreground text-sm'>
							{feed.items.length
								? 'Try a different name or status.'
								: 'Add questions, preview the booking experience, then publish and assign your form.'}
						</p>
						{feed.items.length ? (
							<Button
								variant='outline'
								onClick={() => {
									setSearch('');
									setStatus('all');
								}}
							>
								<Icon name='X' />
								Clear filters
							</Button>
						) : (
							<EditorAction action='add' subject='form' onClick={() => setEditor({})} />
						)}
					</CardContent>
				</Card>
			)}
			<div className='grid gap-4 md:grid-cols-2'>
				{filtered.map((form) => (
					<Card key={form.id}>
						<CardContent className='flex h-full flex-col gap-4 pt-5'>
							<div className='flex items-start justify-between gap-3'>
								<div className='bg-muted rounded-lg p-2.5'>
									<Icon name='ClipboardList' className='size-5' />
								</div>
								<Badge variant={formStatus(form) === 'published' ? 'secondary' : 'outline'}>
									{STATUSES.find((s) => s.value === formStatus(form))?.label.replace(
										'Drafts',
										'Draft',
									)}
								</Badge>
							</div>
							<div className='space-y-2'>
								<h2 className='text-base font-semibold break-words'>{form.name}</h2>
								<p className='text-muted-foreground line-clamp-2 min-h-10 text-sm'>
									{form.description || 'No introduction added.'}
								</p>
							</div>
							<div className='text-muted-foreground flex flex-wrap gap-x-5 gap-y-2 text-xs'>
								<span>{form.fields.length} questions</span>
								<span>
									{form.assignmentCount} {form.assignmentCount === 1 ? 'assignment' : 'assignments'}
								</span>
								<span>
									{form.publishedVersion
										? `Live version ${form.publishedVersion}`
										: 'Not published yet'}
								</span>
							</div>
							<div className='mt-auto flex flex-wrap items-center gap-2 border-t pt-4'>
								<EditorAction action='edit' subject='form' onClick={() => setEditor({ form })} />
								<Button
									variant='outline'
									size='sm'
									onClick={() => setEditor({ form, duplicate: true })}
								>
									<Icon name='Copy' />
									Duplicate
								</Button>
								<Button
									variant='ghost'
									size='icon-sm'
									className='ml-auto'
									aria-label={`Delete ${form.name}`}
									title={
										form.assignmentCount ? 'Unassign this form before deleting it' : 'Delete form'
									}
									disabled={form.assignmentCount > 0}
									onClick={() => {
										setError('');
										setDeleting(form);
									}}
								>
									<Icon name='Trash' />
								</Button>
							</div>
						</CardContent>
					</Card>
				))}
			</div>
			<Dialog
				open={!!deleting}
				onOpenChange={(open) => {
					if (!open && !deletion.isPending) setDeleting(null);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Delete {deleting?.name}?</DialogTitle>
						<DialogDescription>
							This form will be removed from the library. Existing bookings and their answers are
							preserved.
						</DialogDescription>
					</DialogHeader>
					{error && (
						<p role='alert' className='text-destructive'>
							{error}
						</p>
					)}
					<DialogFooter>
						<Button
							variant='outline'
							disabled={deletion.isPending}
							onClick={() => setDeleting(null)}
						>
							<Icon name='X' />
							Cancel
						</Button>
						<Button
							variant='destructive'
							disabled={deletion.isPending}
							onClick={() => void remove()}
						>
							<Icon name='Trash' isLoading={deletion.isPending} />
							Delete form
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

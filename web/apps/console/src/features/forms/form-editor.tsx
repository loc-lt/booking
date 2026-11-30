import {
	ApiError,
	type BookingForm,
	type FieldDefinition,
	getListResourcesQueryOptions,
	getListResourceTypesQueryOptions,
	useAllPages,
	useCreateBookingForm,
	usePublishBookingForm,
	useUpdateBookingForm,
} from '@booking-core/api-client';
import { trackEvent } from '@booking-core/app-kit';
import {
	CustomFieldValuesEditor,
	FieldDefinitionsEditor,
	fieldOptionsAreValid,
} from '@booking-core/custom-fields';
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
	Input,
	Label,
} from '@booking-core/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useState } from 'react';
import { FormTargetsCard } from './form-targets-card';

export function formError(error: unknown) {
	if (error instanceof ApiError) {
		const body = error.body as { detail?: string; errors?: { message: string }[] };
		return (
			body.errors?.map((e) => e.message).join(' ') ||
			body.detail ||
			'Could not save. Reload the latest form and try again.'
		);
	}
	return 'Could not save. Please try again.';
}
export function FormEditor({
	initial,
	duplicate,
	onClose,
}: {
	initial?: BookingForm;
	duplicate?: boolean;
	onClose: () => void;
}) {
	const client = useQueryClient();
	const create = useCreateBookingForm();
	const update = useUpdateBookingForm();
	const publishing = usePublishBookingForm();
	const [saved, setSaved] = useState(duplicate ? undefined : initial);
	const [name, setName] = useState(`${initial?.name ?? ''}${duplicate ? ' (copy)' : ''}`);
	const [description, setDescription] = useState(initial?.description ?? '');
	const [fields, setFields] = useState<FieldDefinition[]>(initial?.fields ?? []);
	const [mobilePreview, setMobilePreview] = useState(false);
	const [answers, setAnswers] = useState<Record<string, unknown>>({});
	const [saving, setSaving] = useState(false);
	const [assigning, setAssigning] = useState(false);
	const [pendingAssignments, setPendingAssignments] = useState(false);
	const busy = saving || assigning;
	const [error, setError] = useState('');
	const [fieldErrors, setFieldErrors] = useState<Record<number, string>>({});
	const [message, setMessage] = useState('');
	const [discard, setDiscard] = useState(false);
	const dirty =
		JSON.stringify([name, description, fields]) !==
		JSON.stringify([saved?.name ?? '', saved?.description ?? '', saved?.fields ?? []]);
	const valid =
		!!name.trim() && fields.every((f) => f.key && f.label.trim() && fieldOptionsAreValid(f));
	const blocker = useBlocker({
		shouldBlockFn: () => dirty || pendingAssignments || busy,
		enableBeforeUnload: dirty || pendingAssignments || busy,
		withResolver: true,
	});
	const types = useAllPages((cursor) => getListResourceTypesQueryOptions({ limit: 100, cursor }));
	const resources = useAllPages((cursor) => getListResourcesQueryOptions({ limit: 100, cursor }));
	const referenceOptions = Object.fromEntries(
		types.items.map((t) => [
			t.id,
			resources.items
				.filter((r) => r.resourceTypeId === t.id)
				.map((r) => ({ value: r.id, label: r.label })),
		]),
	);
	async function save(publish: boolean) {
		setSaving(true);
		setError('');
		setMessage('');
		setFieldErrors({});
		try {
			const data = { name: name.trim(), description, fields };
			let result = saved;
			if (!result || dirty)
				result = result
					? await update.mutateAsync({
							formId: result.id,
							data: { ...data, baseVersion: result.version },
						})
					: await create.mutateAsync({ data });
			setSaved(result);
			setName(result.name);
			setDescription(result.description ?? '');
			setFields(result.fields);
			if (publish) {
				result = await publishing.mutateAsync({
					formId: result.id,
					data: { baseVersion: result.version },
				});
				setSaved(result);
			}
			trackEvent(publish ? 'booking_form_published' : 'booking_form_saved', {
				formId: result.id,
				questionCount: fields.length,
			});
			setMessage(
				publish
					? 'Published. This version is ready for new bookings.'
					: 'Draft saved. Publish when you’re ready.',
			);
			await client.invalidateQueries();
		} catch (e) {
			setError(formError(e));
			if (e instanceof ApiError) {
				const errors = (e.body as { errors?: { field: string; message: string }[] }).errors ?? [];
				setFieldErrors(
					Object.fromEntries(
						errors.flatMap((item) => {
							const match = /^fields\[(\d+)\]/.exec(item.field);
							return match ? [[Number(match[1]), item.message]] : [];
						}),
					),
				);
			}
			await client.invalidateQueries();
		} finally {
			setSaving(false);
		}
	}
	function dismissDiscard() {
		setDiscard(false);
		blocker.reset?.();
	}
	return (
		<div className='mx-auto flex w-full max-w-7xl flex-col gap-5 pb-24'>
			<Button
				variant='ghost'
				size='sm'
				className='-ml-2 w-fit'
				disabled={busy}
				onClick={() => (dirty || pendingAssignments ? setDiscard(true) : onClose())}
			>
				<Icon name='ArrowLeft' />
				All forms
			</Button>
			<div className='grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.75fr)]'>
				<div className='min-w-0 space-y-5'>
					<div className='flex flex-wrap items-center justify-between gap-3'>
						<div className='space-y-2'>
							<div className='flex flex-wrap items-center gap-3'>
								<h1 className='text-xl font-semibold'>
									{saved ? 'Edit form' : duplicate ? 'Duplicate form' : 'Create form'}
								</h1>
								<Badge variant='outline'>
									{saved?.publishedVersion ? `Published v${saved.publishedVersion}` : 'Draft'}
								</Badge>
								{dirty && <span className='text-muted-foreground text-sm'>Unsaved changes</span>}
							</div>
							<p className='text-muted-foreground text-sm'>
								Build the questions people answer when booking. Your changes go live when you
								publish.
							</p>
						</div>
						<Button
							className='lg:hidden'
							variant='outline'
							onClick={() => setMobilePreview(!mobilePreview)}
						>
							<Icon name={mobilePreview ? 'Pencil' : 'Eye'} />
							{mobilePreview ? 'Edit questions' : 'Preview form'}
						</Button>
					</div>

					<fieldset
						disabled={busy}
						className={`min-w-0 space-y-5 ${mobilePreview ? 'hidden lg:block' : ''}`}
					>
						<Card>
							<CardContent className='space-y-4 pt-5'>
								<div>
									<h2 className='font-medium'>Form details</h2>
									<p className='text-muted-foreground text-xs'>
										Give the form a name you’ll recognize when assigning it.
									</p>
								</div>
								<div className='space-y-1.5'>
									<Label htmlFor='form-name'>Name</Label>
									<Input
										id='form-name'
										placeholder='e.g. Visitor information'
										value={name}
										onChange={(e) => {
											setName(e.target.value);
											setMessage('');
										}}
										maxLength={200}
									/>
								</div>
								<div className='space-y-1.5'>
									<Label htmlFor='form-description'>
										Description{' '}
										<span className='text-muted-foreground font-normal'>(optional)</span>
									</Label>
									<Input
										id='form-description'
										placeholder='A short introduction shown above the questions'
										value={description}
										onChange={(e) => {
											setDescription(e.target.value);
											setMessage('');
										}}
										maxLength={2000}
									/>
								</div>
							</CardContent>
						</Card>
						<div className='flex items-center justify-between'>
							<h2 className='font-medium'>
								Questions <span className='text-muted-foreground'>({fields.length})</span>
							</h2>
							<span className='text-muted-foreground text-xs'>Click a question to edit</span>
						</div>
						<FieldDefinitionsEditor
							value={fields}
							onChange={(next) => {
								setFields(next);
								setMessage('');
								setFieldErrors({});
							}}
							fixedScope='booking'
							reorderable
							collapsible
							persistedKeys={saved?.publishedFields.map((f) => f.key) ?? []}
							persistedFields={saved?.fields}
							errors={fieldErrors}
							resourceTypeOptions={types.items.map((t) => ({ value: t.id, label: t.label }))}
						/>
					</fieldset>
				</div>
				<aside
					className={`min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-10rem)] lg:overflow-y-auto lg:pr-1 ${mobilePreview ? '' : 'hidden lg:block'}`}
					aria-label='Form preview'
				>
					<div className='mb-3 flex min-h-7 items-center justify-between'>
						<h2 className='flex items-center gap-2 font-medium'>
							<Icon name='Eye' />
							Live preview
						</h2>
						<Badge variant='secondary'>Booker’s view</Badge>
					</div>
					<Card>
						<CardContent className='space-y-5 pt-5'>
							<div className='space-y-2'>
								<h3 className='text-lg font-semibold break-words'>{name || 'Your form name'}</h3>
								{description && (
									<p className='text-muted-foreground text-sm break-words'>{description}</p>
								)}
							</div>
							{fields.length ? (
								<CustomFieldValuesEditor
									fields={fields.filter((f) => f.key && f.label.trim())}
									values={answers}
									onChange={setAnswers}
									referenceOptions={referenceOptions}
								/>
							) : (
								<div className='text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm'>
									Your questions will appear here as you add them.
								</div>
							)}
							<p className='text-muted-foreground border-t pt-4 text-xs'>
								Try the inputs here. Preview answers are not saved. Resource and time are selected
								separately.
							</p>
						</CardContent>
					</Card>
					<FormTargetsCard
						form={saved}
						types={types}
						resources={resources}
						disabled={busy}
						onBusyChange={setAssigning}
						onPendingChange={setPendingAssignments}
					/>
				</aside>
			</div>
			<div
				className='bg-background sticky bottom-0 z-10 mt-auto -mb-24 flex flex-col items-stretch justify-between gap-3 border-t py-4 sm:flex-row sm:items-center'
				data-testid='form-save-bar'
			>
				<div className='min-w-0 flex-1'>
					{error ? (
						<p role='alert' className='text-destructive text-sm'>
							{error}
						</p>
					) : message ? (
						<p role='status' className='text-sm'>
							{message}
						</p>
					) : (
						<p className='text-muted-foreground text-sm'>
							{dirty
								? 'You have unsaved changes.'
								: saved?.hasUnpublishedChanges
									? 'Draft saved. Your published form is unchanged.'
									: saved?.publishedVersion
										? 'All changes are published.'
										: 'Save a draft to continue later.'}
						</p>
					)}
				</div>
				<div className='flex shrink-0 justify-end gap-2'>
					<Button
						variant='outline'
						disabled={busy || !valid || (!dirty && !!saved)}
						onClick={() => void save(false)}
					>
						<Icon name='Save' isLoading={saving} />
						Save draft
					</Button>
					<Button
						disabled={
							busy ||
							!valid ||
							(!dirty && !!saved?.publishedVersion && !saved.hasUnpublishedChanges)
						}
						onClick={() => void save(true)}
					>
						<Icon name='Check' isLoading={saving} />
						{saving ? 'Saving…' : 'Publish form'}
					</Button>
				</div>
			</div>
			<Dialog
				open={discard || blocker.status === 'blocked'}
				onOpenChange={(open) => {
					if (!open) dismissDiscard();
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Leave without saving?</DialogTitle>
						<DialogDescription>
							Unsaved edits and unapplied assignment selections will be lost. Saved drafts,
							assignments and published versions will stay available.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant='outline' onClick={dismissDiscard}>
							<Icon name='Pencil' />
							Keep editing
						</Button>
						<Button
							variant='destructive'
							disabled={busy}
							onClick={() => {
								setDiscard(false);
								if (blocker.status === 'blocked') blocker.proceed?.();
								else onClose();
							}}
						>
							<Icon name='Trash' />
							Discard changes
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

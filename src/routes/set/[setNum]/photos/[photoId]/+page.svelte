<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, onMount, tick } from 'svelte';
	import {
		buildChecklist,
		type ChecklistRow,
		type Counts,
		type InventoryLine
	} from '$lib/checklist';
	import { deletePhoto, getCheck, getPhoto, savePhotoPieces, type StoredPhoto } from '$lib/db';
	import { loadSet } from '$lib/load-set';
	import {
		assignPiece,
		evenSplit,
		ignorePiece,
		joinPieces,
		nextToAssign,
		photoSummary,
		rankCandidates,
		colourMatches,
		colourOptions,
		rowsInColour,
		splitPiece,
		type PieceChange
	} from '$lib/photos';
	import { cropAround } from '$lib/image';
	import { splitRegion } from '$lib/split';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import Icon from '$lib/components/Icon.svelte';
	import PartImage from '$lib/components/PartImage.svelte';

	const setNum = normaliseSetNumber(page.params.setNum ?? '') ?? '';
	const photoId = page.params.photoId ?? '';
	const photosHref = resolve('/set/[setNum]/photos', { setNum });

	let photo = $state<StoredPhoto | null>(null);
	let url = $state('');
	let lines = $state<InventoryLine[]>([]);
	let counts = $state<Counts>({});
	let error = $state('');
	let loading = $state(true);
	let zoom = $state(1);
	let selectedId = $state<string | null>(null);
	let query = $state('');
	let saving = $state(false);
	/** How many pieces the selected region holds, while the user is choosing; null otherwise. */
	let splitCount = $state<number | null>(null);
	let splitNote = $state('');
	let splitting = $state(false);

	const rows = $derived(buildChecklist(lines, counts));
	const rowByKey = $derived(new Map(rows.map((r) => [r.key, r])));
	const pieces = $derived(photo?.pieces ?? []);
	const summary = $derived(photoSummary(pieces));
	const selected = $derived(pieces.find((p) => p.id === selectedId) ?? null);
	const candidates = $derived.by((): ChecklistRow[] => {
		if (!selected) return [];
		if (query.trim()) return rowsInColour(rows, query, selected.rgb);
		return rankCandidates(rows, selected.rgb).slice(0, 12);
	});
	const colours = $derived(
		selected ? colourOptions(rows, selected.rgb).filter((c) => colourMatches(c.name, query)) : []
	);

	/** Tapping a colour shows all its parts; tapping it again clears the filter. */
	function pickColour(name: string) {
		query = query === name ? '' : name;
	}

	onMount(async () => {
		try {
			const stored = await getPhoto(photoId);
			if (!stored || stored.setNum !== setNum) throw new Error('This photo is no longer here.');
			const inv = await loadSet(setNum);
			lines = inv.lines;
			counts = (await getCheck(setNum))?.counts ?? {};
			photo = stored;
			url = URL.createObjectURL(stored.blob);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	});

	onDestroy(() => url && URL.revokeObjectURL(url));

	async function select(id: string | null) {
		selectedId = id;
		query = '';
		error = '';
		splitCount = null;
		splitNote = '';
		if (!id) return;
		await tick();
		document
			.getElementById(`piece-${id}`)
			?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
	}

	async function apply(change: PieceChange, advance: boolean) {
		if (!photo || saving) return;
		saving = true;
		error = '';
		try {
			counts = await savePhotoPieces($state.snapshot(photo), change.pieces, change.delta);
			photo = { ...photo, pieces: change.pieces };
			if (advance) await select(nextToAssign(change.pieces, selectedId));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	const assign = (key: string | null) =>
		selected && apply(assignPiece($state.snapshot(pieces), selected.id, key), key !== null);

	const toggleIgnored = () =>
		selected &&
		apply(ignorePiece($state.snapshot(pieces), selected.id, !selected.ignored), !selected.ignored);

	/** Splits the selected region into `count` pieces: by shape or colour, else evenly. */
	async function split(count: number) {
		if (!photo || !selected || saving || splitting) return;
		splitting = true;
		const id = selected.id;
		let parts;
		let how: 'found' | 'even' = 'even';
		try {
			const crop = await cropAround(photo.blob, selected, photo.width, photo.height);
			const found = splitRegion(crop.pixels, count);
			if (found) {
				how = 'found';
				parts = found.map((b) => ({
					x: crop.frame.x + b.x * crop.frame.w,
					y: crop.frame.y + b.y * crop.frame.h,
					w: b.w * crop.frame.w,
					h: b.h * crop.frame.h,
					rgb: b.rgb
				}));
			}
		} catch {
			// Reading the photo failed; fall back to dividing the outline.
		}
		if (!selected || selected.id !== id) {
			splitting = false;
			return;
		}
		parts ??= evenSplit($state.snapshot(selected), count, photo.width / photo.height);
		await apply(splitPiece($state.snapshot(pieces), id, parts), false);
		splitting = false;
		if (error) return;
		await select(`${id}.1`);
		splitNote =
			how === 'found'
				? `Split into ${count} pieces.`
				: `Couldn't see where the pieces meet, so the outline was divided into ${count}. Mark any extra as not a piece, or join them back.`;
	}

	const joinBack = () => {
		if (!selected?.splitFrom) return;
		const parentId = selected.splitFrom.id;
		return apply(joinPieces($state.snapshot(pieces), selected.id), false).then(() =>
			select(parentId)
		);
	};

	async function remove() {
		if (!photo) return;
		const assigned = summary.assigned;
		const message = assigned
			? `Delete this photo? The ${assigned} ${assigned === 1 ? 'piece' : 'pieces'} assigned from it come off the count.`
			: 'Delete this photo?';
		if (!confirm(message)) return;
		await deletePhoto($state.snapshot(photo));
		await goto(photosHref);
	}

	/** Shows the selected piece enlarged, cropped from the stored photo with CSS. */
	function cropStyle(p: { x: number; y: number; w: number; h: number }, size: number): string {
		if (!photo) return '';
		const { width: W, height: H } = photo;
		const side = Math.max(40, Math.max(p.w * W, p.h * H) * 1.5);
		const k = size / side;
		const cx = (p.x + p.w / 2) * W;
		const cy = (p.y + p.h / 2) * H;
		return [
			`background-image:url(${url})`,
			`background-size:${W * k}px ${H * k}px`,
			`background-position:${-(cx - side / 2) * k}px ${-(cy - side / 2) * k}px`
		].join(';');
	}

	function boxClass(p: { id: string; assignedKey?: string; ignored?: boolean }): string {
		if (p.id === selectedId) return 'border-[3px] border-accent bg-accent/15';
		if (p.ignored) return 'border border-dashed border-white/80 opacity-50';
		if (p.assignedKey) return 'border-2 border-accent bg-accent/30';
		return 'border-2 border-white outline outline-1 outline-body/70';
	}
</script>

<a class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft" href={photosHref}>
	<Icon name="back" class="size-4" /> Photos
</a>

{#if loading}
	<p class="pt-10 text-sm text-muted">Loading photo…</p>
{:else if error && !photo}
	<p class="mt-6 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
{:else if photo}
	<div class="mt-2 flex items-baseline justify-between">
		<h1 class="text-xl font-semibold tracking-tight">
			<span class="font-mono">{summary.pieces}</span>
			{summary.pieces === 1 ? 'piece' : 'pieces'} found
		</h1>
		<span
			class="font-mono text-sm {summary.toAssign === 0 && summary.pieces > 0
				? 'text-accent'
				: 'text-soft'}"
		>
			{summary.assigned}/{summary.pieces} assigned
		</span>
	</div>
	<p class="mt-1 text-sm text-muted">
		Tap a piece to say what it is. Tap anything that isn't a piece and mark it so.
	</p>

	<div class="mt-3 flex items-center gap-2 text-sm">
		<span class="label">Zoom</span>
		{#each [1, 2, 3] as level (level)}
			<button
				class="rounded-md border px-3 py-1 font-semibold {zoom === level
					? 'border-body bg-body text-panel'
					: 'border-line-strong bg-panel text-soft'}"
				onclick={() => (zoom = level)}
			>
				{level}×
			</button>
		{/each}
		<button
			class="ml-auto rounded-md bg-accent px-3 py-1 font-semibold text-accent-ink disabled:opacity-40"
			disabled={summary.toAssign === 0}
			onclick={() => select(nextToAssign(pieces, selectedId))}
		>
			Next piece
		</button>
	</div>

	<div class="-mx-4 mt-3 overflow-auto border-y border-line bg-body">
		<div class="relative" style="width: {zoom * 100}%">
			<img src={url} alt="Pieces on the mat" class="block w-full select-none" draggable="false" />
			{#each pieces as p (p.id)}
				<button
					id="piece-{p.id}"
					class="absolute rounded-sm {boxClass(p)}"
					style="left: {(p.x - 0.006) * 100}%; top: {(p.y - 0.006 * (photo.width / photo.height)) *
						100}%; width: {(p.w + 0.012) * 100}%; height: {(p.h +
						0.012 * (photo.width / photo.height)) *
						100}%"
					aria-label={p.assignedKey
						? `Piece ${p.id}: ${rowByKey.get(p.assignedKey)?.partName ?? 'assigned'}`
						: `Piece ${p.id}: not assigned`}
					onclick={() => select(p.id)}
				></button>
			{/each}
		</div>
	</div>

	{#if summary.pieces === 0}
		<p class="mt-4 text-sm text-muted">
			No pieces found. Try a mat in a colour none of the pieces share, with the pieces spread out.
		</p>
	{/if}

	<button class="mt-10 btn-secondary w-full gap-2" onclick={remove}>
		<Icon name="trash" class="size-4" /> Delete photo
	</button>

	{#if selected}
		{@const current = selected.assignedKey ? rowByKey.get(selected.assignedKey) : undefined}
		<div
			class="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-h-[65dvh] max-w-lg flex-col border-t border-line bg-panel"
			style="padding-bottom: env(safe-area-inset-bottom)"
			role="dialog"
			aria-label="What is this piece?"
		>
			<div class="flex gap-3 border-b border-line p-3">
				<div
					class="size-24 shrink-0 rounded-sm border border-line bg-ink"
					style={cropStyle(selected, 96)}
				></div>
				<div class="min-w-0 flex-1">
					<div class="flex items-start justify-between gap-2">
						<p class="label">Piece {selected.id.slice(1)}</p>
						<button class="text-sm font-semibold text-soft" onclick={() => select(null)}>
							Close
						</button>
					</div>
					{#if current}
						<p class="mt-1 truncate text-sm font-semibold">{current.partName}</p>
						<p class="text-xs text-muted">{current.colorName} · {current.partNum}</p>
					{:else if selected.ignored}
						<p class="mt-1 text-sm text-muted">Marked as not a piece.</p>
					{:else}
						<p class="mt-1 text-sm text-muted">Not assigned yet.</p>
					{/if}
					<div class="mt-2 flex flex-wrap gap-2 text-xs">
						<button
							class="rounded-md border border-line-strong px-2 py-1 font-semibold"
							onclick={toggleIgnored}
						>
							{selected.ignored ? 'It is a piece' : 'Not a piece'}
						</button>
						{#if !selected.ignored}
							<button
								class="rounded-md border px-2 py-1 font-semibold {splitCount
									? 'border-body bg-body text-panel'
									: 'border-line-strong'}"
								aria-expanded={splitCount !== null}
								onclick={() => (splitCount = splitCount ? null : 2)}
							>
								More than one piece
							</button>
						{/if}
						{#if current}
							<button
								class="rounded-md border border-line-strong px-2 py-1 font-semibold"
								onclick={() => assign(null)}
							>
								Unassign
							</button>
						{/if}
						{#if selected.splitFrom}
							<button
								class="rounded-md border border-line-strong px-2 py-1 font-semibold"
								onclick={joinBack}
							>
								Join back
							</button>
						{/if}
					</div>
				</div>
			</div>
			{#if splitCount}
				<div class="flex items-center gap-2 border-b border-line p-3 text-sm">
					<span class="font-semibold">How many pieces?</span>
					<button
						class="size-9 rounded-md border border-line-strong bg-panel text-lg"
						aria-label="One fewer"
						disabled={splitCount <= 2}
						onclick={() => (splitCount = Math.max(2, (splitCount ?? 2) - 1))}
					>
						−
					</button>
					<span class="w-6 text-center font-mono text-lg">{splitCount}</span>
					<button
						class="size-9 rounded-md border border-line-strong bg-panel text-lg"
						aria-label="One more"
						disabled={splitCount >= 9}
						onclick={() => (splitCount = Math.min(9, (splitCount ?? 2) + 1))}
					>
						+
					</button>
					<button
						class="ml-auto rounded-md bg-accent px-3 py-2 font-semibold text-accent-ink disabled:opacity-40"
						disabled={saving || splitting}
						onclick={() => split(splitCount ?? 2)}
					>
						Split
					</button>
				</div>
			{/if}
			{#if splitNote}
				<p class="mx-3 mt-3 rounded-md bg-ink p-2 text-sm text-soft" role="status">{splitNote}</p>
			{/if}
			{#if error}
				<p
					class="mx-3 mt-3 rounded-md border border-accent/40 bg-accent-wash p-2 text-sm"
					role="alert"
				>
					Couldn't save: {error}
				</p>
			{/if}
			<div class="p-3 pb-0">
				<label class="label" for="colour-filter">Colour</label>
				<input
					id="colour-filter"
					class="mt-1 w-full field py-2 text-sm"
					type="search"
					autocomplete="off"
					placeholder="Type a colour, e.g. grey"
					bind:value={query}
				/>
				<div class="-mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3 pb-1">
					{#each colours as c (c.name)}
						<button
							type="button"
							class="flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold {query ===
							c.name
								? 'border-body bg-body text-panel'
								: 'border-line-strong bg-panel text-soft'}"
							aria-pressed={query === c.name}
							onclick={() => pickColour(c.name)}
						>
							<span
								class="inline-block size-3 rounded-sm border border-line-strong"
								style="background:#{c.rgb}"
							></span>
							{c.name}
						</button>
					{/each}
				</div>
				{#if !query.trim()}
					<p class="mt-2 label">Closest colours first</p>
				{/if}
			</div>
			<ul class="flex-1 divide-y divide-line overflow-y-auto">
				{#each candidates as row (row.key)}
					<li>
						<button
							class="flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-40 {row.key ===
							selected.assignedKey
								? 'bg-accent-wash'
								: ''}"
							disabled={saving}
							onclick={() => assign(row.key)}
						>
							<PartImage src={row.imgUrl} class="size-10" />
							<span
								class="inline-block size-3 shrink-0 rounded-sm border border-line-strong"
								style="background:#{row.colorRgb}"
							></span>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-sm font-semibold">{row.partName}</span>
								<span class="block truncate text-xs text-muted">
									{row.colorName} · {row.partNum}
								</span>
							</span>
							<span class="font-mono text-xs {row.missing === 0 ? 'text-accent' : 'text-soft'}">
								{row.found}/{row.needed}
							</span>
						</button>
					</li>
				{:else}
					<li class="px-3 py-4 text-sm text-muted">No colour in this set matches.</li>
				{/each}
			</ul>
		</div>
	{/if}

	{#if error && !selected}
		<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
	{/if}
{/if}

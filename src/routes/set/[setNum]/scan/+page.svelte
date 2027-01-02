<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, onMount } from 'svelte';
	import {
		byLikelyColour,
		matchToSet,
		recognisePiece,
		type Box,
		type Recognition
	} from '$lib/brickognize';
	import { aimInVideo, cutSquare, squareAround, toJpeg } from '$lib/camera';
	import {
		buildChecklist,
		summarise,
		type ChecklistRow,
		type Counts,
		type InventoryLine
	} from '$lib/checklist';
	import { addSamePiece, addScan, getCheck, listScans, removeScan, type StoredScan } from '$lib/db';
	import { decode } from '$lib/image';
	import { loadSet } from '$lib/load-set';
	import { colourMatches } from '$lib/photos';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import Icon from '$lib/components/Icon.svelte';
	import PartImage from '$lib/components/PartImage.svelte';

	/** Picture sent to be identified, and the smaller one kept with the count (about 4 KB). */
	const SEND_SIDE = 320;
	const KEEP_SIDE = 160;

	/** How much of the view the aiming square covers. */
	const SIZES = [
		{ label: 'Small', share: 0.25 },
		{ label: 'Medium', share: 0.4 },
		{ label: 'Large', share: 0.65 }
	];

	const setNum = normaliseSetNumber(page.params.setNum ?? '') ?? '';

	let lines = $state.raw<InventoryLine[]>([]);
	let counts = $state.raw<Counts>({});
	let scans = $state.raw<{ scan: StoredScan; url: string }[]>([]);
	let loading = $state(true);
	let loadError = $state('');

	let video = $state<HTMLVideoElement>();
	let view = $state<HTMLDivElement>();
	let viewWidth = $state(0);
	let viewHeight = $state(0);
	let cameraOn = $state(false);
	let starting = $state(false);
	let cameraError = $state('');
	let share = $state(0.4);
	/** Where the aiming square is, as fractions of the view. */
	let aim = $state({ x: 0.5, y: 0.5 });

	/** The piece being identified: waiting, answered, failed, or just counted. */
	let step = $state<'idle' | 'identifying' | 'choose' | 'failed' | 'counted'>('idle');
	let found = $state.raw<Recognition | null>(null);
	let problem = $state('');
	let pieceUrl = $state('');
	let colour = $state('');
	let saving = $state(false);
	let lastId = $state('');

	let stream: MediaStream | null = null;
	let picture: Blob | null = null;
	let request: AbortController | null = null;
	let gone = false;

	const rows = $derived(buildChecklist(lines, counts));
	const rowByKey = $derived(new Map(rows.map((r) => [r.key, r])));
	const summary = $derived(summarise(rows));
	const side = $derived(Math.min(viewWidth, viewHeight) * share);
	const matches = $derived(found ? matchToSet(rows, found) : []);
	const others = $derived.by(() => {
		if (!found) return [];
		const all = byLikelyColour(rows, found);
		if (colour.trim()) return all.filter((r) => colourMatches(r.colorName, colour));
		return all.filter((r) => !matches.includes(r)).slice(0, 12);
	});
	const last = $derived(scans.find((s) => s.scan.id === lastId)?.scan ?? null);
	const lastRow = $derived(last ? (rowByKey.get(last.key) ?? null) : null);

	onMount(async () => {
		try {
			if (!setNum) throw new Error('No set number given.');
			const inv = await loadSet(setNum);
			lines = inv.lines;
			counts = (await getCheck(setNum))?.counts ?? {};
			const saved = await listScans(setNum);
			if (gone) return;
			scans = saved.map((scan) => ({ scan, url: URL.createObjectURL(scan.picture) }));
			// Lists saved before scanning existed lack the numbers that guesses are matched by.
			if (lines.some((l) => !l.bricklinkIds)) {
				loadSet(setNum, { refresh: true }).then(
					(fresh) => (lines = fresh.lines),
					() => {} // Offline or no key: part numbers and colour names still match most parts.
				);
			}
		} catch (e) {
			loadError = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	});

	onDestroy(() => {
		gone = true;
		request?.abort();
		stopCamera();
		if (pieceUrl) URL.revokeObjectURL(pieceUrl);
		for (const s of scans) URL.revokeObjectURL(s.url);
	});

	function stopCamera() {
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		cameraOn = false;
	}

	async function startCamera() {
		cameraError = '';
		starting = true;
		try {
			if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
			const media = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					facingMode: { ideal: 'environment' },
					width: { ideal: 1920 },
					height: { ideal: 1080 }
				}
			});
			if (gone || !video) {
				media.getTracks().forEach((t) => t.stop());
				return;
			}
			stream = media;
			// The phone can take the camera away (a call, another app): offer to start it again.
			media.getVideoTracks()[0]?.addEventListener('ended', stopCamera);
			video.srcObject = media;
			await video.play();
			cameraOn = true;
		} catch (e) {
			stopCamera();
			const name = e instanceof Error ? e.name : '';
			cameraError =
				name === 'NotAllowedError'
					? "The camera is blocked for this site. Allow it in your browser's site settings, or take a photo of one piece instead."
					: "Couldn't open the camera. Try again, or take a photo of one piece instead.";
		} finally {
			starting = false;
		}
	}

	/** Taps anywhere on the view aim at that spot and identify what is there. */
	function onTap(event: MouseEvent) {
		if (!view || step === 'identifying' || saving) return;
		const box = view.getBoundingClientRect();
		// A keyboard "click" has no position: use the middle.
		aim =
			event.detail === 0
				? { x: 0.5, y: 0.5 }
				: {
						x: (event.clientX - box.left) / box.width,
						y: (event.clientY - box.top) / box.height
					};
		void scan();
	}

	function scan() {
		if (!video?.videoWidth || step === 'identifying' || saving) return;
		const square = aimInVideo(
			{ x: aim.x * viewWidth, y: aim.y * viewHeight },
			side,
			{ width: viewWidth, height: viewHeight },
			{ width: video.videoWidth, height: video.videoHeight }
		);
		return identify(cutSquare(video, square, SEND_SIDE));
	}

	/** Without a live camera: the middle square of an ordinary photo. */
	async function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		try {
			const source = await decode(file);
			const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
			const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
			const s = Math.min(w, h);
			const canvas = cutSquare(source, { x: (w - s) / 2, y: (h - s) / 2, side: s }, SEND_SIDE);
			if ('close' in source) source.close();
			await identify(canvas);
		} catch {
			cameraError = 'Could not open that photo. Try another.';
		}
	}

	function keep(canvas: HTMLCanvasElement, box: Box | null) {
		const trimmed = box
			? cutSquare(canvas, squareAround(box, canvas.width), KEEP_SIDE)
			: cutSquare(canvas, { x: 0, y: 0, side: canvas.width }, KEEP_SIDE);
		picture = toJpeg(trimmed, 0.7);
		if (pieceUrl) URL.revokeObjectURL(pieceUrl);
		pieceUrl = URL.createObjectURL(picture);
	}

	async function identify(canvas: HTMLCanvasElement) {
		request?.abort();
		const mine = new AbortController();
		request = mine;
		step = 'identifying';
		found = null;
		problem = '';
		colour = '';
		try {
			keep(canvas, null);
			const result = await recognisePiece(toJpeg(canvas, 0.75), { signal: mine.signal });
			if (mine.signal.aborted) return;
			keep(canvas, result.box);
			found = result;
			step = 'choose';
		} catch (e) {
			if (mine.signal.aborted) return;
			problem = e instanceof Error ? e.message : String(e);
			step = 'failed';
		}
	}

	function dismiss() {
		request?.abort();
		step = 'idle';
		found = null;
		problem = '';
	}

	async function change(work: () => Promise<void>) {
		if (saving) return;
		saving = true;
		problem = '';
		try {
			await work();
		} catch (e) {
			problem = `Couldn't save: ${e instanceof Error ? e.message : String(e)}`;
		} finally {
			saving = false;
		}
	}

	const confirmPiece = (row: ChecklistRow) =>
		change(async () => {
			if (!picture) return;
			const saved = await addScan(setNum, row.key, picture);
			counts = saved.counts;
			scans = [{ scan: saved.scan, url: URL.createObjectURL(saved.scan.picture) }, ...scans];
			lastId = saved.scan.id;
			found = null;
			step = 'counted';
		});

	const oneMore = (id: string) =>
		change(async () => {
			counts = (await addSamePiece(id)) ?? counts;
			scans = scans.map((s) =>
				s.scan.id === id ? { ...s, scan: { ...s.scan, quantity: s.scan.quantity + 1 } } : s
			);
		});

	const undo = (id: string) =>
		change(async () => {
			counts = (await removeScan(id)) ?? counts;
			const removed = scans.find((s) => s.scan.id === id);
			scans = scans.filter((s) => s.scan.id !== id);
			if (removed) URL.revokeObjectURL(removed.url);
			if (id === lastId && step === 'counted') step = 'idle';
		});
</script>

{#snippet partRow(row: ChecklistRow)}
	<li>
		<button
			class="flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-40"
			disabled={saving}
			onclick={() => confirmPiece(row)}
		>
			<PartImage src={row.imgUrl} class="size-12" />
			<span
				class="inline-block size-3 shrink-0 rounded-sm border border-line-strong"
				style="background:#{row.colorRgb}"
			></span>
			<span class="min-w-0 flex-1">
				<span class="block truncate text-sm font-semibold">{row.partName}</span>
				<span class="block truncate text-xs text-muted">{row.colorName} · {row.partNum}</span>
			</span>
			<span class="font-mono text-xs {row.missing === 0 ? 'text-accent' : 'text-soft'}">
				{row.found}/{row.needed}
			</span>
		</button>
	</li>
{/snippet}

<div class="mt-2 flex items-center justify-between gap-3">
	<a
		class="inline-flex items-center gap-1 text-sm font-semibold text-soft"
		href={resolve('/set/[setNum]', { setNum })}
	>
		<Icon name="back" class="size-4" /> Set {setNum}
	</a>
	{#if lines.length}
		<span class="font-mono text-sm">{summary.found}/{summary.needed}</span>
	{/if}
</div>
<h1 class="sr-only">Scan pieces one by one</h1>

{#if loading}
	<p class="pt-10 text-sm text-muted">Loading parts list…</p>
{:else if loadError}
	<p class="mt-6 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{loadError}</p>
{:else}
	<div
		bind:this={view}
		bind:clientWidth={viewWidth}
		bind:clientHeight={viewHeight}
		class="relative -mx-4 mt-2 overflow-hidden bg-body {cameraOn ? 'h-[55dvh]' : 'h-0'}"
	>
		<video bind:this={video} class="h-full w-full object-cover" playsinline muted></video>
		<button
			class="absolute inset-0"
			aria-label="Identify the piece in the aiming square"
			disabled={!cameraOn}
			onclick={onTap}
		></button>
		<span
			class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 outline outline-1 outline-body/60 {step ===
			'identifying'
				? 'animate-pulse border-accent'
				: 'border-white'}"
			style="left: {aim.x * 100}%; top: {aim.y * 100}%; width: {side}px; height: {side}px"
		></span>
	</div>

	{#if cameraOn}
		<p class="mt-3 text-sm text-soft">
			Move over the pieces and tap one. Fit it inside the square.
		</p>
		<div class="mt-2 flex items-center gap-2 text-sm">
			<span class="label">Square</span>
			{#each SIZES as s (s.label)}
				<button
					class="rounded-md border px-3 py-1.5 font-semibold {share === s.share
						? 'border-body bg-body text-panel'
						: 'border-line-strong bg-panel text-soft'}"
					aria-pressed={share === s.share}
					onclick={() => (share = s.share)}
				>
					{s.label}
				</button>
			{/each}
		</div>
	{:else}
		<p class="label">Scan</p>
		<p class="mt-1 text-2xl font-semibold tracking-tight">One piece at a time</p>
		<p class="mt-2 text-sm leading-6 text-soft">
			Move the camera over your pieces and tap one. Pick the right part from the suggestions and it
			is counted, then go on to the next.
		</p>
		<p class="mt-3 card p-3 text-sm leading-6 text-soft">
			Each piece you tap is sent as a small picture to
			<a class="underline" href="https://brickognize.com/terms-of-service/" rel="external">
				Brickognize
			</a>, a separate service, to be identified. Its terms let it keep and reuse those pictures.
			Only the square is sent, never the whole view, so keep people and papers out of it.
		</p>
		<button class="mt-4 btn-primary w-full gap-2" disabled={starting} onclick={startCamera}>
			<Icon name="camera" class="size-5" />
			{starting ? 'Opening camera…' : 'Start camera'}
		</button>
		{#if cameraError}
			<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm" role="alert">
				{cameraError}
			</p>
			<label class="mt-2 btn-secondary w-full">
				Photograph one piece
				<input
					class="sr-only"
					type="file"
					accept="image/*"
					capture="environment"
					onchange={onFile}
				/>
			</label>
		{/if}
	{/if}

	{#if scans.length}
		<h2 class="mt-8 mb-2 label">Scanned</h2>
		<ul class="divide-y divide-line card {step === 'idle' ? '' : 'mb-[50dvh]'}">
			{#each scans as { scan, url } (scan.id)}
				{@const row = rowByKey.get(scan.key)}
				<li class="flex items-center gap-3 py-2 pl-3">
					<img src={url} alt="" class="size-12 shrink-0 rounded-sm object-cover" />
					<span class="min-w-0 flex-1">
						<span class="block truncate text-sm font-semibold">{row?.partName ?? scan.key}</span>
						<span class="block truncate text-xs text-muted">{row?.colorName ?? ''}</span>
					</span>
					<span class="font-mono text-sm">×{scan.quantity}</span>
					<button
						class="p-3 text-muted disabled:opacity-40"
						aria-label="Remove {row?.partName ?? 'this piece'} from the count"
						disabled={saving}
						onclick={() => undo(scan.id)}
					>
						<Icon name="trash" class="size-4" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	{#if step !== 'idle'}
		<section
			class="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-h-[50dvh] max-w-lg flex-col border-t border-line bg-panel"
			style="padding-bottom: env(safe-area-inset-bottom)"
			aria-label="Identified piece"
		>
			<div class="flex items-center gap-3 border-b border-line p-3" aria-live="polite">
				{#if pieceUrl}
					<img src={pieceUrl} alt="" class="size-14 shrink-0 rounded-sm object-cover" />
				{/if}
				<div class="min-w-0 flex-1 text-sm">
					{#if step === 'identifying'}
						<p class="font-semibold">Identifying…</p>
					{:else if step === 'failed'}
						<p>{problem}</p>
					{:else if step === 'counted' && lastRow && last}
						<p class="truncate font-semibold">{lastRow.partName}</p>
						<p class="text-xs text-muted">
							{lastRow.colorName} · counted {last.quantity} ·
							<span class="font-mono">{lastRow.found}/{lastRow.needed}</span>
						</p>
					{:else if found?.unsure}
						<p class="font-semibold">Not sure about this one</p>
						<p class="text-xs text-muted">Move closer, or pick it below.</p>
					{:else if matches.length}
						<p class="font-semibold">Which one is it?</p>
					{:else if found}
						<p class="font-semibold">Not in this set's list</p>
						<p class="truncate text-xs text-muted">Looks like: {found.parts[0]?.name}</p>
					{/if}
				</div>
				<button class="p-2 text-sm font-semibold text-soft" onclick={dismiss}>
					{step === 'identifying' ? 'Cancel' : 'Close'}
				</button>
			</div>

			{#if step === 'counted' && last}
				<div class="grid grid-cols-2 gap-2 p-3">
					<button class="btn-secondary" disabled={saving} onclick={() => undo(last.id)}>
						Undo
					</button>
					<button class="btn-primary" disabled={saving} onclick={() => oneMore(last.id)}>
						+1 more the same
					</button>
				</div>
			{/if}

			{#if problem && step !== 'failed'}
				<p class="mx-3 mt-3 rounded-md bg-accent-wash p-2 text-sm" role="alert">{problem}</p>
			{/if}

			{#if step === 'choose'}
				<div class="overflow-y-auto">
					{#if matches.length}
						<ul class="divide-y divide-line">
							{#each matches as row (row.key)}{@render partRow(row)}{/each}
						</ul>
					{/if}
					<div class="border-t border-line p-3 pb-2">
						<label class="label" for="colour">
							{matches.length ? 'None of these? Pick by colour' : 'Pick by colour'}
						</label>
						<input
							id="colour"
							class="mt-1 w-full field py-2"
							type="search"
							autocomplete="off"
							placeholder="Type a colour, e.g. grey"
							bind:value={colour}
						/>
					</div>
					<ul class="divide-y divide-line">
						{#each others as row (row.key)}
							{@render partRow(row)}
						{:else}
							<li class="px-3 py-4 text-sm text-muted">No colour in this set matches.</li>
						{/each}
					</ul>
				</div>
			{/if}
		</section>
	{/if}
{/if}

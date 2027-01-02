<script lang="ts">
	import { resolve } from '$app/paths';
	import { onDestroy, onMount } from 'svelte';
	import { listPhotos, recentSets, type StoredPhoto } from '$lib/db';
	import { detectPieces } from '$lib/detect';
	import { preparePhoto } from '$lib/image';
	import { gridPoints, guidedPoints, selectMasks, type Mask } from '$lib/masks';
	import { loadModel, segmentImage, type Device, type Loaded } from '$lib/segment';
	import Icon from '$lib/components/Icon.svelte';

	type Mode = 'guided' | 'grid';

	const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator;

	// The graphics chip is faster but gave corrupted outlines on a real phone.
	let device = $state<Device>('wasm');
	let mode = $state<Mode>('grid');
	let stored = $state<{ photo: StoredPhoto; label: string }[]>([]);
	let storedId = $state('');
	let file = $state<File | null>(null);
	let running = $state(false);
	let status = $state('');
	let error = $state('');
	let imageUrl = $state('');
	let overlay = $state<HTMLCanvasElement>();
	let result = $state<{ text: string; simple: number; found: number } | null>(null);
	let copied = $state(false);
	const loaded: Partial<Record<Device, Loaded>> = {};

	onMount(async () => {
		const sets = await recentSets();
		const all: { photo: StoredPhoto; label: string }[] = [];
		for (const { set } of sets) {
			for (const photo of await listPhotos(set.setNum)) {
				all[all.length] = {
					photo,
					label: `${set.name} · ${new Date(photo.createdAt).toLocaleString('en-ZA', {
						dateStyle: 'medium',
						timeStyle: 'short'
					})}`
				};
			}
		}
		stored = all.reverse().slice(0, 30);
	});

	onDestroy(() => imageUrl && URL.revokeObjectURL(imageUrl));

	function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		file = input.files?.[0] ?? null;
		if (file) storedId = '';
	}

	const mb = (bytes: number) => (bytes / 1e6).toFixed(1);

	function draw(masks: Mask[], w: number, h: number) {
		if (!overlay) return;
		overlay.width = w;
		overlay.height = h;
		const ctx = overlay.getContext('2d');
		if (!ctx) return;
		const img = ctx.createImageData(w, h);
		masks.forEach((m, i) => {
			// Spread hues so neighbouring pieces get different colours.
			const hue = (i * 137.5) % 360;
			const [r, g, b] = hslToRgb(hue, 0.9, 0.55);
			for (let c = 0; c < m.cells.length; c++) {
				if (!m.cells[c]) continue;
				img.data.set([r, g, b, 150], c * 4);
			}
		});
		ctx.putImageData(img, 0, 0);
	}

	function hslToRgb(h: number, s: number, l: number): [number, number, number] {
		const k = (n: number) => (n + h / 30) % 12;
		const a = s * Math.min(l, 1 - l);
		const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
		return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
	}

	async function run() {
		const source = storedId ? stored.find((s) => s.photo.id === storedId)?.photo.blob : file;
		if (!source) {
			error = 'Take or choose a photo first.';
			return;
		}
		running = true;
		error = '';
		result = null;
		copied = false;
		try {
			status = 'Preparing the photo…';
			const prepared = await preparePhoto(source);
			if (imageUrl) URL.revokeObjectURL(imageUrl);
			imageUrl = URL.createObjectURL(prepared.blob);
			const t0 = performance.now();
			const simple = detectPieces(prepared.pixels).pieces;
			const simpleMs = performance.now() - t0;

			const lib = await import('@huggingface/transformers');
			// Models come from Hugging Face; don't look for copies on this site first.
			lib.env.allowLocalModels = false;
			const image = await lib.RawImage.fromBlob(prepared.blob);
			const points =
				mode === 'guided'
					? guidedPoints(simple, image.width, image.height)
					: gridPoints(16, image.width, image.height);
			if (points.length === 0) throw new Error('No pieces to point the model at. Try grid mode.');

			let firstLoad = false;
			if (!loaded[device]) {
				firstLoad = true;
				status = 'Loading the model…';
				const progress: Record<string, [number, number]> = {};
				loaded[device] = await loadModel(lib, device, (p) => {
					progress[p.file] = [p.loaded, p.total];
					const done = Object.values(progress).reduce((s, [l]) => s + l, 0);
					const total = Object.values(progress).reduce((s, [, t]) => s + t, 0);
					status = `Downloading the model: ${mb(done)} of ${mb(total)} MB…`;
				});
			}
			const model = loaded[device]!;
			status = 'Looking at the photo…';
			const seg = await segmentImage(model, image, points, {
				onProgress: (done) => (status = `Checking point ${done} of ${points.length}…`)
			});
			const kept = selectMasks(seg.masks);
			draw(kept, seg.gridW, seg.gridH);

			const lines = [
				`Finding pieces test · ${new Date().toISOString().slice(0, 16)}`,
				`Device: ${navigator.userAgent}`,
				`Graphics chip (WebGPU) available: ${hasWebGPU ? 'yes' : 'no'} · used: ${device}`,
				`Mode: ${mode === 'guided' ? 'guided by the simple detector' : 'grid 16×16'} · prompts: ${seg.prompts}`,
				`Photo: ${image.width}×${image.height}`,
				`Model load: ${firstLoad ? Math.round(model.loadMs) + ' ms (first time, includes download)' : 'already loaded'}`,
				`Encode: ${Math.round(seg.encodeMs)} ms · masks: ${Math.round(seg.decodeMs)} ms (${(seg.decodeMs / seg.prompts).toFixed(0)} ms each)`,
				`Simple detector: ${simple.length} pieces in ${Math.round(simpleMs)} ms`,
				`Model: ${kept.length} pieces (from ${seg.masks.length} raw masks)`
			];
			result = { text: lines.join('\n'), simple: simple.length, found: kept.length };
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			running = false;
			status = '';
		}
	}

	async function copy() {
		if (!result) return;
		try {
			await navigator.clipboard.writeText(result.text);
			copied = true;
		} catch {
			error = 'Copying was blocked. Select the text below and copy it instead.';
		}
	}
</script>

<a
	class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft"
	href={resolve('/lab')}
>
	<Icon name="back" class="size-4" /> Experiments
</a>
<h1 class="mt-2 text-2xl font-semibold tracking-tight">Finding pieces</h1>
<p class="mt-2 text-sm leading-6 text-soft">
	Runs a small AI model (SlimSAM) on this phone and times it. The first run downloads up to about 40
	MB (the AI runtime and the model), so use Wi-Fi. After that the browser keeps a copy. The photo
	stays on the phone. With the settings chosen below, allow about two minutes a photo.
</p>

<div class="mt-6 grid grid-cols-2 gap-2">
	<label class="btn-secondary gap-2 {running ? 'pointer-events-none opacity-40' : ''}">
		<Icon name="camera" class="size-5" /> Take photo
		<input
			class="sr-only"
			type="file"
			accept="image/*"
			capture="environment"
			disabled={running}
			onchange={onFile}
		/>
	</label>
	<label class="btn-secondary {running ? 'pointer-events-none opacity-40' : ''}">
		Choose photo
		<input class="sr-only" type="file" accept="image/*" disabled={running} onchange={onFile} />
	</label>
</div>
{#if file}<p class="mt-2 text-sm text-soft">Photo ready: {file.name}</p>{/if}

{#if stored.length}
	<label class="mt-4 block label" for="stored">Or use a photo you've already taken</label>
	<select id="stored" class="mt-1 w-full field" bind:value={storedId} disabled={running}>
		<option value="">–</option>
		{#each stored as s (s.photo.id)}
			<option value={s.photo.id}>{s.label}</option>
		{/each}
	</select>
{/if}

<fieldset class="mt-4" disabled={running}>
	<legend class="label">Run on</legend>
	<div class="mt-1 flex gap-2 text-sm">
		<label class="flex items-center gap-2 card px-3 py-2 {hasWebGPU ? '' : 'opacity-40'}">
			<input type="radio" bind:group={device} value="webgpu" disabled={!hasWebGPU} /> Graphics chip (unreliable)
		</label>
		<label class="flex items-center gap-2 card px-3 py-2">
			<input type="radio" bind:group={device} value="wasm" /> Processor
		</label>
	</div>
	{#if !hasWebGPU}
		<p class="mt-1 text-xs text-muted">This browser doesn't offer the graphics chip (WebGPU).</p>
	{/if}
</fieldset>

<fieldset class="mt-4" disabled={running}>
	<legend class="label">Where to look</legend>
	<div class="mt-1 flex gap-2 text-sm">
		<label class="flex items-center gap-2 card px-3 py-2">
			<input type="radio" bind:group={mode} value="guided" /> Guided (fast)
		</label>
		<label class="flex items-center gap-2 card px-3 py-2">
			<input type="radio" bind:group={mode} value="grid" /> Whole photo (slow)
		</label>
	</div>
</fieldset>

<button class="mt-6 btn-primary w-full" disabled={running} onclick={run}>
	{running ? 'Running…' : 'Run test'}
</button>
{#if status}<p class="mt-2 text-sm text-muted" role="status">{status}</p>{/if}
{#if error}
	<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
{/if}

{#if imageUrl}
	<div class="relative -mx-4 mt-6 bg-body">
		<img src={imageUrl} alt="The pieces tested" class="block w-full" />
		<canvas
			bind:this={overlay}
			class="pointer-events-none absolute inset-0 h-full w-full [image-rendering:pixelated]"
		></canvas>
	</div>
{/if}

{#if result}
	<p class="mt-4 text-sm">
		The model found <span class="font-mono font-semibold">{result.found}</span> pieces; the current
		method found <span class="font-mono font-semibold">{result.simple}</span>. Check the coloured
		outlines against the photo: count what was missed, merged or outlined wrongly.
	</p>
	<button class="mt-4 btn-primary w-full" onclick={copy}>
		{copied ? 'Copied' : 'Copy results'}
	</button>
	<pre
		class="mt-4 overflow-x-auto card p-3 text-xs leading-5 whitespace-pre-wrap select-all">{result.text}</pre>
{/if}

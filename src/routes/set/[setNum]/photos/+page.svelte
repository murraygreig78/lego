<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, onMount } from 'svelte';
	import { addPhoto, listPhotos, type StoredPhoto } from '$lib/db';
	import { detectPieces } from '$lib/detect';
	import { preparePhoto } from '$lib/image';
	import { photoSummary } from '$lib/photos';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import Icon from '$lib/components/Icon.svelte';

	const setNum = normaliseSetNumber(page.params.setNum ?? '') ?? '';

	let photos = $state<{ photo: StoredPhoto; url: string }[]>([]);
	let busy = $state(false);
	let error = $state('');

	onMount(async () => {
		photos = (await listPhotos(setNum))
			.reverse()
			.map((photo) => ({ photo, url: URL.createObjectURL(photo.blob) }));
	});

	onDestroy(() => photos.forEach((p) => URL.revokeObjectURL(p.url)));

	async function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		busy = true;
		error = '';
		try {
			const prepared = await preparePhoto(file);
			const { pieces } = detectPieces(prepared.pixels);
			const id = await addPhoto({
				setNum,
				blob: prepared.blob,
				width: prepared.width,
				height: prepared.height,
				pieces
			});
			await goto(resolve('/set/[setNum]/photos/[photoId]', { setNum, photoId: id }));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}
</script>

<a
	class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft"
	href={resolve('/set/[setNum]', { setNum })}
>
	<Icon name="back" class="size-4" /> Set {setNum}
</a>
<h1 class="mt-2 text-2xl font-semibold tracking-tight">Photograph pieces</h1>

<div class="mt-4 card p-4 text-sm text-soft">
	<p class="label">For a good count</p>
	<ul class="mt-2 list-disc space-y-1 pl-5">
		<li>
			Use a plain matte mat or sheet in a colour none of the pieces share. Light blue works for most
			sets.
		</li>
		<li>Spread the pieces out so none touch. Touching pieces are found as one.</li>
		<li>Hold the phone straight above, in even daylight, without flash.</li>
		<li>Fill the frame with the mat. Photograph a colour group, or about 50 pieces, at a time.</li>
	</ul>
</div>

<div class="mt-4 grid grid-cols-2 gap-2">
	<label class="btn-primary gap-2 {busy ? 'pointer-events-none opacity-40' : ''}">
		<Icon name="camera" class="size-5" /> Take photo
		<input
			class="sr-only"
			type="file"
			accept="image/*"
			capture="environment"
			disabled={busy}
			onchange={onFile}
		/>
	</label>
	<label class="btn-secondary {busy ? 'pointer-events-none opacity-40' : ''}">
		Choose photo
		<input class="sr-only" type="file" accept="image/*" disabled={busy} onchange={onFile} />
	</label>
</div>

{#if busy}
	<p class="mt-4 text-sm text-muted" role="status">Finding pieces…</p>
{/if}
{#if error}
	<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
{/if}

<p class="mt-2 text-xs text-muted">Photos stay on this device. Nothing is uploaded.</p>

{#if photos.length > 0}
	<h2 class="mt-8 mb-2 label">Photos of this set</h2>
	<ul class="divide-y divide-line card">
		{#each photos as { photo, url } (photo.id)}
			{@const s = photoSummary(photo.pieces)}
			<li>
				<a
					class="flex items-center gap-3 px-3 py-2"
					href={resolve('/set/[setNum]/photos/[photoId]', { setNum, photoId: photo.id })}
				>
					<img src={url} alt="" class="size-16 shrink-0 rounded-sm object-cover" />
					<div class="min-w-0 flex-1">
						<p class="text-sm font-semibold">
							{s.pieces}
							{s.pieces === 1 ? 'piece' : 'pieces'}
						</p>
						<p class="text-xs text-muted">
							{s.toAssign === 0 && s.pieces > 0 ? 'All assigned' : `${s.toAssign} to assign`} ·
							{new Date(photo.createdAt).toLocaleString('en-ZA', {
								dateStyle: 'medium',
								timeStyle: 'short'
							})}
						</p>
					</div>
					<span
						class="font-mono text-sm {s.toAssign === 0 && s.pieces > 0
							? 'text-accent'
							: 'text-soft'}"
					>
						{s.assigned}/{s.pieces}
					</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { buildChecklist } from '$lib/checklist';
	import { listPhotos, recentSets, type RecentSet } from '$lib/db';
	import { cropFrom, decode } from '$lib/image';
	import { measureRegion } from '$lib/measure';
	import {
		formatReport,
		runShortlistTest,
		VARIANTS,
		type MeasuredPiece,
		type PhotoMeasures,
		type Report
	} from '$lib/shortlist-test';
	import Icon from '$lib/components/Icon.svelte';

	type Choice = { recent: RecentSet; photos: number; assigned: number };

	let choices = $state<Choice[]>([]);
	let setNum = $state('');
	let running = $state(false);
	let progress = $state('');
	let report = $state<Report | null>(null);
	let text = $state('');
	let copied = $state(false);
	let error = $state('');

	onMount(async () => {
		const sets = await recentSets();
		const all = await Promise.all(
			sets.map(async (recent) => {
				const photos = await listPhotos(recent.set.setNum);
				const assigned = photos.reduce(
					(n, p) => n + p.pieces.filter((piece) => piece.assignedKey).length,
					0
				);
				return { recent, photos: photos.length, assigned };
			})
		);
		choices = all.filter((c) => c.assigned > 0);
		setNum = choices[0]?.recent.set.setNum ?? '';
	});

	const pause = () => new Promise((r) => setTimeout(r, 0));

	async function run() {
		const choice = choices.find((c) => c.recent.set.setNum === setNum);
		if (!choice) return;
		running = true;
		report = null;
		copied = false;
		error = '';
		try {
			const rows = buildChecklist(choice.recent.lines);
			const photos = await listPhotos(setNum);
			const total = photos.reduce((n, p) => n + p.pieces.filter((x) => !x.ignored).length, 0);
			let done = 0;
			const measured: PhotoMeasures[] = [];
			for (const photo of photos) {
				const source = await decode(photo.blob);
				const pieces: MeasuredPiece[] = [];
				for (const piece of photo.pieces) {
					if (piece.ignored) continue;
					const crop = cropFrom(source, piece, photo.width, photo.height);
					const m = measureRegion(crop.pixels);
					pieces[pieces.length] = {
						key: piece.assignedKey,
						detectedRgb: piece.rgb,
						rgb: m?.rgb ?? piece.rgb,
						long: m ? m.long / crop.scale : 0,
						short: m ? m.short / crop.scale : 0
					};
					done++;
					if (done % 5 === 0) {
						progress = `Measuring piece ${done} of ${total}…`;
						await pause();
					}
				}
				if ('close' in source) source.close();
				measured[measured.length] = { photoId: photo.id, pieces };
			}
			report = runShortlistTest(measured, rows);
			text = formatReport(report, setNum, navigator.userAgent);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			running = false;
			progress = '';
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
		} catch {
			error = 'Copying was blocked. Select the text below and copy it instead.';
		}
	}

	const pct = (x: number) => `${Math.round(x * 100)}%`;
</script>

<a
	class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft"
	href={resolve('/lab')}
>
	<Icon name="back" class="size-4" /> Experiments
</a>
<h1 class="mt-2 text-2xl font-semibold tracking-tight">Shortlist accuracy</h1>
<p class="mt-2 text-sm leading-6 text-soft">
	Uses the pieces you've assigned in your photos as the right answers, measures each one's size and
	colour, and checks where the right part lands in the shortlist. Assign at least 30 pieces first.
</p>

{#if choices.length === 0}
	<p class="mt-6 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">
		No set has assigned pieces yet. Photograph some pieces and assign them, then come back.
	</p>
{:else}
	<label class="mt-6 block label" for="set">Set</label>
	<select id="set" class="mt-1 w-full field" bind:value={setNum} disabled={running}>
		{#each choices as c (c.recent.set.setNum)}
			<option value={c.recent.set.setNum}>
				{c.recent.set.name} ({c.recent.set.setNum}) · {c.assigned} assigned in {c.photos}
				{c.photos === 1 ? 'photo' : 'photos'}
			</option>
		{/each}
	</select>
	<button class="mt-3 btn-primary w-full" disabled={running || !setNum} onclick={run}>
		{running ? 'Running…' : 'Run test'}
	</button>
	{#if progress}<p class="mt-2 text-sm text-muted" role="status">{progress}</p>{/if}
{/if}

{#if error}
	<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
{/if}

{#if report}
	<h2 class="mt-8 mb-2 label">Right part in the top 1 / 3 / 10</h2>
	<ul class="divide-y divide-line card">
		{#each VARIANTS as v (v.id)}
			{@const s = report.stats[v.id]}
			<li class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
				<span>{v.label}</span>
				<span class="shrink-0 font-mono">{pct(s.top1)} / {pct(s.top3)} / {pct(s.top10)}</span>
			</li>
		{/each}
	</ul>
	<p class="mt-2 text-xs text-muted">
		{report.cases.length} pieces · {report.rowsWithSize} of {report.rows} parts have a size in their name.
	</p>
	<button class="mt-4 btn-primary w-full" onclick={copy}>
		{copied ? 'Copied' : 'Copy results'}
	</button>
	<pre
		class="mt-4 overflow-x-auto card p-3 text-xs leading-5 whitespace-pre-wrap select-all">{text}</pre>
{/if}

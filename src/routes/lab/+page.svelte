<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { scanOutcomes } from '$lib/db';
	import { summariseOutcomes } from '$lib/scan-shortlist';
	import Icon from '$lib/components/Icon.svelte';

	let scans = $state.raw<ReturnType<typeof summariseOutcomes> | null>(null);
	onMount(async () => (scans = summariseOutcomes(await scanOutcomes())));

	const pct = (share: number) => `${Math.round(share * 100)}%`;
</script>

<a
	class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft"
	href={resolve('/settings')}
>
	<Icon name="back" class="size-4" /> Settings
</a>
<p class="mt-4 label">Experiments</p>
<h1 class="mt-1 text-3xl font-semibold tracking-tight">Tests for the next version</h1>
<p class="mt-2 text-sm leading-6 text-soft">
	These measure how well better piece finding and shortlisting would work on this phone. They don't
	change your sets or counts, and no photos are uploaded.
</p>

<ul class="mt-6 divide-y divide-line card">
	<li>
		<a class="block px-4 py-3" href={resolve('/lab/segment')}>
			<span class="block font-semibold">Finding pieces</span>
			<span class="block text-sm text-muted">
				Runs a small AI model on a photo and times it. Downloads up to about 40 MB the first time.
			</span>
		</a>
	</li>
	<li>
		<a class="block px-4 py-3" href={resolve('/lab/shortlist')}>
			<span class="block font-semibold">Shortlist accuracy</span>
			<span class="block text-sm text-muted">
				Checks where the right part lands when ranked by colour and size, using pieces you have
				already assigned.
			</span>
		</a>
	</li>
</ul>

{#if scans?.phone.n}
	<h2 class="mt-8 label">Your scans: right part in the top 1 / 3 / 10</h2>
	<dl class="mt-2 divide-y divide-line card text-sm">
		{#each [{ label: 'This phone, by colour and size', s: scans.phone }, { label: 'Brickognize, when asked', s: scans.online }] as { label, s } (label)}
			<div class="flex items-center justify-between gap-3 px-4 py-3">
				<dt>{label} <span class="text-muted">({s.n})</span></dt>
				<dd class="font-mono whitespace-nowrap">
					{s.n ? `${pct(s.top1)} / ${pct(s.top3)} / ${pct(s.top10)}` : '–'}
				</dd>
			</div>
		{/each}
	</dl>
	<p class="mt-2 text-xs text-muted">
		Counts each piece you confirmed in Scan pieces one by one. Size was used for {scans.sized} of
		{scans.phone.n}. You only ask Brickognize about the hard ones, so its figure isn't a fair
		comparison.
	</p>
{/if}

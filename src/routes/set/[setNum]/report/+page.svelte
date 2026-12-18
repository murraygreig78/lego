<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { APP_NAME, REPORT_LEVEL } from '$lib/app';
	import {
		buildChecklist,
		missingAsRebrickableCsv,
		summarise,
		type ChecklistRow,
		type InventoryLine,
		type SetInfo
	} from '$lib/checklist';
	import { getCheck } from '$lib/db';
	import { loadSet } from '$lib/load-set';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import PartImage from '$lib/components/PartImage.svelte';

	const setNum = normaliseSetNumber(page.params.setNum ?? '');

	let set = $state<SetInfo | null>(null);
	let lines = $state<InventoryLine[]>([]);
	let counts = $state<Record<string, number>>({});
	let updatedAt = $state<string | null>(null);
	let error = $state('');

	const rows = $derived(buildChecklist(lines, counts));
	const summary = $derived(summarise(rows));
	const missing = $derived(rows.filter((r) => r.missing > 0));
	const found = $derived(rows.filter((r) => r.needed > 0 && r.missing === 0));
	const surplus = $derived(rows.filter((r) => r.surplus > 0));
	const spareCount = $derived(rows.reduce((n, r) => n + r.spares, 0));
	const checkHref = resolve('/set/[setNum]', { setNum: setNum ?? '' });

	onMount(async () => {
		if (!setNum) {
			error = 'No set number given.';
			return;
		}
		try {
			const inv = await loadSet(setNum);
			const check = await getCheck(setNum);
			set = inv.set;
			lines = inv.lines;
			counts = check?.counts ?? {};
			updatedAt = check?.updatedAt ?? null;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	});

	const date = (iso: string | null) =>
		iso
			? new Date(iso).toLocaleDateString('en-ZA', {
					day: 'numeric',
					month: 'long',
					year: 'numeric'
				})
			: 'not started';

	function downloadCsv() {
		if (!set) return;
		const blob = new Blob([missingAsRebrickableCsv(rows)], { type: 'text/csv' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `${set.setNum}-missing.csv`;
		a.click();
		URL.revokeObjectURL(a.href);
	}

	const swatch = (row: ChecklistRow) => `background:#${row.colorRgb}`;
</script>

<div class="mx-auto max-w-3xl bg-white px-6 py-6 print:max-w-none print:p-0">
	<nav class="no-print mb-6 flex flex-wrap gap-2 text-sm">
		<a class="rounded-lg bg-stone-100 px-3 py-2" href={checkHref}>← Back to counting</a>
		<button
			class="rounded-lg bg-stone-900 px-3 py-2 font-medium text-white"
			onclick={() => print()}
		>
			Print or save as PDF
		</button>
		{#if missing.length}
			<button class="rounded-lg bg-stone-100 px-3 py-2" onclick={downloadCsv}>
				Missing parts CSV (Rebrickable)
			</button>
		{/if}
	</nav>

	{#if error}
		<p class="text-red-800">{error}</p>
	{:else if set}
		<header class="flex items-start justify-between gap-4 border-b-2 border-stone-900 pb-4">
			<div>
				<p class="text-xs font-semibold tracking-wide text-stone-500 uppercase">
					{APP_NAME} · Set inventory report
				</p>
				<h1 class="mt-1 text-2xl font-bold">{set.name}</h1>
				<p class="text-stone-600">Set {set.setNum} · {set.year}</p>
				<p class="mt-2 text-sm">
					{REPORT_LEVEL.manual} Last updated {date(updatedAt)}.
				</p>
			</div>
			{#if set.imgUrl}<img src={set.imgUrl} alt="" class="h-24 w-32 object-contain" />{/if}
		</header>

		<section class="print-avoid-break mt-4 grid grid-cols-4 gap-2 text-center">
			<div class="rounded border border-stone-300 p-2">
				<div class="text-xl font-bold tabular-nums">{summary.needed}</div>
				<div class="text-xs text-stone-600">parts in set</div>
			</div>
			<div class="rounded border border-stone-300 p-2">
				<div class="text-xl font-bold tabular-nums">{summary.found}</div>
				<div class="text-xs text-stone-600">found</div>
			</div>
			<div class="rounded border border-stone-300 p-2">
				<div class="text-xl font-bold tabular-nums">{summary.missing}</div>
				<div class="text-xs text-stone-600">missing ({summary.rowsMissing} kinds)</div>
			</div>
			<div class="rounded border border-stone-300 p-2">
				<div class="text-xl font-bold tabular-nums">{summary.percent}%</div>
				<div class="text-xs text-stone-600">
					{summary.complete ? 'complete' : 'complete so far'}
				</div>
			</div>
		</section>
		<p class="mt-2 text-xs text-stone-500">
			Spare parts ({spareCount}) are not counted: the number Lego packs varies, so a missing spare
			doesn't make a set incomplete.
		</p>

		{#if missing.length}
			<h2 class="mt-6 text-lg font-bold">Missing</h2>
			{@render table(missing, 'missing')}
		{:else}
			<p class="mt-6 font-semibold">Nothing missing.</p>
		{/if}

		{#if surplus.length}
			<h2 class="mt-6 text-lg font-bold">More than the set needs</h2>
			<p class="text-xs text-stone-500">Spares, or pieces from another set.</p>
			{@render table(surplus, 'surplus')}
		{/if}

		{#if found.length}
			<h2 class="mt-6 text-lg font-bold">Found</h2>
			{@render table(found, 'found')}
		{/if}

		<footer class="mt-8 border-t border-stone-300 pt-2 text-xs text-stone-500">
			Parts list from Rebrickable. Part images © their owners. LEGO® is a trademark of the LEGO
			Group, which does not sponsor, authorise or endorse this report.
		</footer>
	{/if}
</div>

{#snippet table(list: ChecklistRow[], kind: 'missing' | 'found' | 'surplus')}
	<table class="mt-2 w-full border-collapse text-sm">
		<thead>
			<tr class="border-b border-stone-400 text-left text-xs text-stone-600">
				{#if kind === 'missing'}<th class="w-6 py-1">✓</th>{/if}
				<th class="w-12 py-1"></th>
				<th class="py-1">Part</th>
				<th class="py-1">Colour</th>
				{#if kind === 'missing'}
					<th class="py-1 text-right">Need</th>
					<th class="py-1 text-right">Found</th>
					<th class="py-1 text-right">Short</th>
				{:else if kind === 'surplus'}
					<th class="py-1 text-right">Need</th>
					<th class="py-1 text-right">Extra</th>
				{:else}
					<th class="py-1 text-right">Qty</th>
				{/if}
			</tr>
		</thead>
		<tbody>
			{#each list as row (row.key)}
				<tr class="print-avoid-break border-b border-stone-200">
					{#if kind === 'missing'}<td class="py-1">
							<span class="inline-block size-3.5 border border-stone-500"></span>
						</td>{/if}
					<td class="py-1"><PartImage src={row.imgUrl} class="size-9" /></td>
					<td class="py-1">
						<div>{row.partName}</div>
						<div class="text-xs text-stone-500">
							{row.partNum}{row.elementIds[0] ? ` · element ${row.elementIds[0]}` : ''}
						</div>
					</td>
					<td class="py-1">
						<span
							class="inline-block size-3 rounded-sm border border-stone-400 align-middle"
							style={swatch(row)}
						></span>
						{row.colorName}
					</td>
					{#if kind === 'missing'}
						<td class="py-1 text-right tabular-nums">{row.needed}</td>
						<td class="py-1 text-right tabular-nums">{row.found}</td>
						<td class="py-1 text-right font-semibold tabular-nums">{row.missing}</td>
					{:else if kind === 'surplus'}
						<td class="py-1 text-right tabular-nums">{row.needed}</td>
						<td class="py-1 text-right tabular-nums">{row.surplus}</td>
					{:else}
						<td class="py-1 text-right tabular-nums">{row.needed}</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

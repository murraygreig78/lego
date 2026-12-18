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
	import Icon from '$lib/components/Icon.svelte';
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

<div class="mx-auto max-w-3xl bg-panel px-6 py-6 print:max-w-none print:p-0">
	<nav class="no-print mb-6 flex flex-wrap gap-2 text-sm">
		<a class="btn-secondary gap-1 px-3 py-2" href={checkHref}>
			<Icon name="back" class="h-4 w-4" /> Back to counting
		</a>
		<button class="btn-primary gap-2 px-3 py-2" onclick={() => print()}>
			<Icon name="print" class="h-4 w-4" /> Print or save as PDF
		</button>
		{#if missing.length}
			<button class="btn-secondary gap-2 px-3 py-2" onclick={downloadCsv}>
				<Icon name="download" class="h-4 w-4" />
				Missing parts CSV (Rebrickable)
			</button>
		{/if}
	</nav>

	{#if error}
		<p class="rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
	{:else if set}
		<header class="flex items-start justify-between gap-4 border-b-2 border-accent pb-4">
			<div>
				<p class="label">
					{APP_NAME} · Set inventory report
				</p>
				<h1 class="mt-1 text-2xl font-semibold tracking-tight">{set.name}</h1>
				<p class="font-mono text-sm text-soft">Set {set.setNum} · {set.year}</p>
				<p class="mt-2 text-sm">
					{REPORT_LEVEL.manual} Last updated {date(updatedAt)}.
				</p>
			</div>
			{#if set.imgUrl}<img src={set.imgUrl} alt="" class="h-24 w-32 object-contain" />{/if}
		</header>

		<section class="print-avoid-break mt-4 grid grid-cols-4 gap-2 text-center">
			<div class="card p-2">
				<div class="font-mono text-2xl font-semibold">{summary.needed}</div>
				<div class="text-[11px] tracking-[0.12em] text-muted uppercase">parts in set</div>
			</div>
			<div class="card p-2">
				<div class="font-mono text-2xl font-semibold">{summary.found}</div>
				<div class="text-[11px] tracking-[0.12em] text-muted uppercase">found</div>
			</div>
			<div class="card p-2">
				<div class="font-mono text-2xl font-semibold">{summary.missing}</div>
				<div class="text-[11px] tracking-[0.12em] text-muted uppercase">
					missing ({summary.rowsMissing} kinds)
				</div>
			</div>
			<div class="card p-2">
				<div class="font-mono text-2xl font-semibold">{summary.percent}%</div>
				<div class="text-[11px] tracking-[0.12em] text-muted uppercase">
					{summary.complete ? 'complete' : 'complete so far'}
				</div>
			</div>
		</section>
		<p class="mt-2 text-xs text-muted">
			Spare parts ({spareCount}) are not counted: the number Lego packs varies, so a missing spare
			doesn't make a set incomplete.
		</p>

		{#if missing.length}
			<h2 class="mt-8 label">Missing</h2>
			{@render table(missing, 'missing')}
		{:else}
			<p class="mt-8 font-semibold text-accent">Nothing missing.</p>
		{/if}

		{#if surplus.length}
			<h2 class="mt-8 label">More than the set needs</h2>
			<p class="mt-1 text-xs text-muted">Spares, or pieces from another set.</p>
			{@render table(surplus, 'surplus')}
		{/if}

		{#if found.length}
			<h2 class="mt-8 label">Found</h2>
			{@render table(found, 'found')}
		{/if}

		<footer class="mt-8 border-t border-line pt-2 text-xs text-muted">
			Parts list from Rebrickable. Part images © their owners. LEGO® is a trademark of the LEGO
			Group, which does not sponsor, authorise or endorse this report.
		</footer>
	{/if}
</div>

{#snippet table(list: ChecklistRow[], kind: 'missing' | 'found' | 'surplus')}
	<table class="mt-2 w-full border-collapse text-sm">
		<thead>
			<tr class="border-b border-body text-left text-[11px] tracking-[0.12em] text-muted uppercase">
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
				<tr class="print-avoid-break border-b border-line">
					{#if kind === 'missing'}<td class="py-1">
							<span class="inline-block size-3.5 rounded-sm border border-soft"></span>
						</td>{/if}
					<td class="py-1"><PartImage src={row.imgUrl} class="size-9" /></td>
					<td class="py-1">
						<div>{row.partName}</div>
						<div class="font-mono text-xs text-muted">
							{row.partNum}{row.elementIds[0] ? ` · element ${row.elementIds[0]}` : ''}
						</div>
					</td>
					<td class="py-1">
						<span
							class="inline-block size-3 rounded-sm border border-line-strong align-middle"
							style={swatch(row)}
						></span>
						{row.colorName}
					</td>
					{#if kind === 'missing'}
						<td class="py-1 text-right font-mono">{row.needed}</td>
						<td class="py-1 text-right font-mono">{row.found}</td>
						<td class="py-1 text-right font-mono font-semibold text-accent">{row.missing}</td>
					{:else if kind === 'surplus'}
						<td class="py-1 text-right font-mono">{row.needed}</td>
						<td class="py-1 text-right font-mono">{row.surplus}</td>
					{:else}
						<td class="py-1 text-right font-mono">{row.needed}</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

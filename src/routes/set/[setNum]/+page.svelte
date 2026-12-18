<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import {
		buildChecklist,
		groupByColour,
		summarise,
		type Counts,
		type InventoryLine,
		type SetInfo
	} from '$lib/checklist';
	import { getCheck, resetCheck, saveCounts } from '$lib/db';
	import { loadSet } from '$lib/load-set';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import PartImage from '$lib/components/PartImage.svelte';

	type Filter = 'todo' | 'all' | 'done';

	const setNum = normaliseSetNumber(page.params.setNum ?? '');

	let set = $state<SetInfo | null>(null);
	let lines = $state<InventoryLine[]>([]);
	let counts = $state<Counts>({});
	let error = $state('');
	let loading = $state(true);
	let filter = $state<Filter>('todo');

	const rows = $derived(buildChecklist(lines, counts));
	const summary = $derived(summarise(rows));
	const visible = $derived(
		rows.filter((r) =>
			filter === 'all' ? true : filter === 'todo' ? r.missing > 0 : r.needed > 0 && r.missing === 0
		)
	);
	const groups = $derived(groupByColour(visible));
	const reportHref = resolve('/set/[setNum]/report', { setNum: setNum ?? '' });

	async function load(refresh = false) {
		if (!setNum) {
			error = 'No set number given.';
			loading = false;
			return;
		}
		loading = true;
		error = '';
		try {
			const inv = await loadSet(setNum, { refresh });
			set = inv.set;
			lines = inv.lines;
			counts = (await getCheck(setNum))?.counts ?? {};
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		void load();
	});

	function setCount(key: string, value: number) {
		if (!setNum) return;
		counts = { ...counts, [key]: Math.max(0, value) };
		void saveCounts(setNum, $state.snapshot(counts));
	}

	async function reset() {
		if (!setNum || !confirm('Clear all counts for this set?')) return;
		await resetCheck(setNum);
		counts = {};
	}
</script>

{#if loading}
	<p class="text-stone-500">Loading parts list…</p>
{:else if error}
	<p class="rounded-lg border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>
	<a class="mt-4 inline-block underline" href={resolve('/')}>Back</a>
{:else if set}
	<div class="flex gap-4">
		{#if set.imgUrl}
			<img src={set.imgUrl} alt="" class="h-20 w-28 rounded bg-white object-contain" />
		{/if}
		<div>
			<h1 class="text-xl leading-tight font-bold">{set.name}</h1>
			<p class="text-sm text-stone-600">{set.setNum} · {set.year} · {summary.needed} parts</p>
		</div>
	</div>

	<div
		class="sticky top-0 z-10 -mx-4 mt-4 border-b border-stone-200 bg-stone-100/95 px-4 py-3 backdrop-blur"
	>
		<div class="flex items-baseline justify-between">
			<span class="text-2xl font-bold tabular-nums">{summary.found} / {summary.needed}</span>
			<span
				class="tabular-nums {summary.complete ? 'font-semibold text-green-700' : 'text-stone-600'}"
			>
				{summary.complete ? 'Complete' : `${summary.missing} missing`}
			</span>
		</div>
		<div class="mt-2 h-2 overflow-hidden rounded bg-stone-300">
			<div class="h-full bg-green-600" style="width: {summary.percent}%"></div>
		</div>
		<div class="mt-3 flex gap-2 text-sm" role="tablist">
			{#each [['todo', 'To find'], ['all', 'All'], ['done', 'Done']] as [value, label] (value)}
				<button
					role="tab"
					aria-selected={filter === value}
					class="rounded-full px-3 py-1 {filter === value ? 'bg-stone-900 text-white' : 'bg-white'}"
					onclick={() => (filter = value as Filter)}
				>
					{label}
				</button>
			{/each}
			<a class="ml-auto rounded-full bg-white px-3 py-1 font-medium" href={reportHref}>Report</a>
		</div>
	</div>

	{#if groups.length === 0}
		<p class="mt-6 text-stone-600">
			{filter === 'todo' ? 'Nothing left to find.' : 'Nothing here yet.'}
		</p>
	{/if}

	{#each groups as group (group.colour)}
		<h2 class="mt-6 flex items-center gap-2 text-sm font-semibold">
			<span
				class="inline-block size-4 rounded-sm border border-stone-400"
				style="background:#{group.rgb}"
			></span>
			{group.colour}
		</h2>
		<ul class="mt-2 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
			{#each group.rows as row (row.key)}
				<li class="flex items-center gap-3 px-3 py-2">
					<PartImage src={row.imgUrl} class="size-12" />
					<div class="min-w-0 flex-1">
						<p class="truncate text-sm font-medium">{row.partName}</p>
						<p class="text-xs text-stone-500">
							{row.partNum}{row.spares ? ` · +${row.spares} spare` : ''}
						</p>
					</div>
					<div class="flex items-center gap-1">
						<button
							class="size-9 rounded-lg bg-stone-100 text-lg"
							aria-label="One fewer {row.partName}"
							onclick={() => setCount(row.key, row.found - 1)}
						>
							−
						</button>
						<button
							class="w-16 text-center tabular-nums {row.missing === 0 && row.needed > 0
								? 'font-semibold text-green-700'
								: ''}"
							title="Mark all found"
							onclick={() => setCount(row.key, row.needed)}
						>
							{row.found}/{row.needed}
						</button>
						<button
							class="size-9 rounded-lg bg-stone-900 text-lg text-white"
							aria-label="One more {row.partName}"
							onclick={() => setCount(row.key, row.found + 1)}
						>
							+
						</button>
					</div>
				</li>
			{/each}
		</ul>
	{/each}

	<div class="mt-10 flex gap-4 text-sm text-stone-600">
		<button class="underline" onclick={() => load(true)}>Refresh parts list</button>
		<button class="underline" onclick={reset}>Clear counts</button>
	</div>
{/if}

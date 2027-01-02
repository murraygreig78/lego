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
	import { getCheck, listPhotos, markOpened, resetCheck, saveCounts } from '$lib/db';
	import { loadSet } from '$lib/load-set';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import Icon from '$lib/components/Icon.svelte';
	import PartZoom from '$lib/components/PartZoom.svelte';

	type Filter = 'todo' | 'all' | 'done';

	const setNum = normaliseSetNumber(page.params.setNum ?? '');

	let set = $state<SetInfo | null>(null);
	let lines = $state<InventoryLine[]>([]);
	let counts = $state<Counts>({});
	let error = $state('');
	let loading = $state(true);
	let filter = $state<Filter>('todo');
	let photoCount = $state(0);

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
			photoCount = (await listPhotos(setNum)).length;
			void markOpened(setNum);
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
		const message = photoCount
			? 'Clear all counts and scanned pieces for this set? Photos are kept, but their pieces become unassigned.'
			: 'Clear all counts and scanned pieces for this set?';
		if (!setNum || !confirm(message)) return;
		await resetCheck(setNum);
		counts = {};
	}
</script>

{#if loading}
	<p class="pt-10 text-sm text-muted">Loading parts list…</p>
{:else if error}
	<p class="mt-6 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">{error}</p>
	<a class="mt-4 btn-secondary w-full" href={resolve('/')}>Back</a>
{:else if set}
	<div class="mt-4 flex gap-4">
		{#if set.imgUrl}
			<img src={set.imgUrl} alt="" class="h-20 w-28 shrink-0 card object-contain p-1" />
		{/if}
		<div>
			<p class="label">Set {set.setNum}</p>
			<h1 class="mt-1 text-xl leading-tight font-semibold tracking-tight">{set.name}</h1>
			<p class="mt-1 text-sm text-muted">{set.year} · {summary.needed} parts</p>
		</div>
	</div>

	<a
		class="mt-4 btn-primary w-full gap-2"
		href={resolve('/set/[setNum]/scan', { setNum: setNum ?? '' })}
	>
		<Icon name="camera" class="size-5" /> Scan pieces one by one
	</a>
	<a
		class="mt-2 btn-secondary w-full gap-2"
		href={resolve('/set/[setNum]/photos', { setNum: setNum ?? '' })}
	>
		{photoCount
			? `Photos (${photoCount}) · experimental`
			: 'Photograph many at once · experimental'}
	</a>

	<div
		class="sticky top-0 z-10 -mx-4 mt-4 border-b border-line bg-ink/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-md"
	>
		<div class="flex items-baseline justify-between">
			<span class="font-mono text-3xl font-semibold">
				{summary.found}<span class="text-muted">/{summary.needed}</span>
			</span>
			<span class="text-sm font-semibold {summary.complete ? 'text-accent' : 'text-soft'}">
				{summary.complete ? 'Complete' : `${summary.missing} missing`}
			</span>
		</div>
		<div class="mt-2 h-1.5 overflow-hidden rounded-sm bg-line">
			<div class="h-full bg-accent" style="width: {summary.percent}%"></div>
		</div>
		<div class="mt-3 flex gap-2 text-sm" role="tablist">
			{#each [['todo', 'To find'], ['all', 'All'], ['done', 'Done']] as [value, label] (value)}
				<button
					role="tab"
					aria-selected={filter === value}
					class="rounded-md border px-3 py-1.5 font-semibold {filter === value
						? 'border-body bg-body text-panel'
						: 'border-line-strong bg-panel text-soft'}"
					onclick={() => (filter = value as Filter)}
				>
					{label}
				</button>
			{/each}
			<a
				class="ml-auto rounded-md bg-accent px-3 py-1.5 font-semibold text-accent-ink"
				href={reportHref}
			>
				Report
			</a>
		</div>
	</div>

	{#if groups.length === 0}
		<p class="mt-6 text-sm text-muted">
			{filter === 'todo' ? 'Nothing left to find.' : 'Nothing here yet.'}
		</p>
	{/if}

	{#each groups as group (group.colour)}
		<h2 class="mt-6 mb-2 flex items-center gap-2 label">
			<span
				class="inline-block size-3.5 rounded-sm border border-line-strong"
				style="background:#{group.rgb}"
			></span>
			{group.colour}
		</h2>
		<ul class="divide-y divide-line card">
			{#each group.rows as row (row.key)}
				<li class="flex items-center gap-3 px-3 py-2">
					<PartZoom part={row} class="size-12" />
					<div class="min-w-0 flex-1">
						<p class="truncate text-sm font-semibold">{row.partName}</p>
						<p class="font-mono text-xs text-muted">
							{row.partNum}{row.spares ? ` · +${row.spares} spare` : ''}
						</p>
					</div>
					<div class="flex items-center gap-1">
						<button
							class="size-9 rounded-md border border-line-strong bg-panel text-lg"
							aria-label="One fewer {row.partName}"
							onclick={() => setCount(row.key, row.found - 1)}
						>
							−
						</button>
						<button
							class="w-16 text-center font-mono text-sm {row.missing === 0 && row.needed > 0
								? 'font-semibold text-accent'
								: 'text-soft'}"
							title="Mark all found"
							onclick={() => setCount(row.key, row.needed)}
						>
							{row.found}/{row.needed}
						</button>
						<button
							class="size-9 rounded-md bg-accent text-lg text-accent-ink"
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

	<div class="mt-10 grid grid-cols-2 gap-2">
		<button class="btn-secondary" onclick={() => load(true)}>Refresh parts list</button>
		<button class="btn-secondary" onclick={reset}>Clear counts</button>
	</div>
{/if}

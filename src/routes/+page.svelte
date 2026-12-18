<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { buildChecklist, summarise } from '$lib/checklist';
	import { getApiKey, getInventory, recentChecks } from '$lib/db';
	import { normaliseSetNumber } from '$lib/rebrickable';

	type Recent = { setNum: string; name: string; percent: number; updatedAt: string };

	let input = $state('');
	let error = $state('');
	let hasKey = $state(true);
	let recent = $state<Recent[]>([]);

	onMount(async () => {
		hasKey = Boolean(await getApiKey());
		const checks = await recentChecks();
		recent = await Promise.all(
			checks.map(async ({ check, set }) => {
				const inv = await getInventory(check.setNum);
				const summary = summarise(buildChecklist(inv?.lines ?? [], check.counts));
				return {
					setNum: check.setNum,
					name: set?.name ?? check.setNum,
					percent: summary.percent,
					updatedAt: check.updatedAt
				};
			})
		);
	});

	function start(event: SubmitEvent) {
		event.preventDefault();
		const setNum = normaliseSetNumber(input);
		if (!setNum) {
			error = 'Enter the set number from the box or manual, for example 75192 or 10294-1.';
			return;
		}
		void goto(resolve('/set/[setNum]', { setNum }));
	}
</script>

<h1 class="text-2xl font-bold">Is this set complete?</h1>
<p class="mt-2 text-stone-600">
	Enter the set number. You'll get its official parts list to count against, then a report you can
	print showing what's there and what's missing.
</p>

{#if !hasKey}
	<p class="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
		Add your Rebrickable API key in <a class="underline" href={resolve('/settings')}>Settings</a> before
		looking up a set.
	</p>
{/if}

<form class="mt-6 flex gap-2" onsubmit={start}>
	<label class="sr-only" for="set">Set number</label>
	<input
		id="set"
		bind:value={input}
		inputmode="text"
		autocomplete="off"
		placeholder="Set number, e.g. 75192"
		class="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-3 text-lg"
	/>
	<button class="rounded-lg bg-stone-900 px-5 py-3 font-semibold text-white" type="submit">
		Check
	</button>
</form>
{#if error}<p class="mt-2 text-sm text-red-700">{error}</p>{/if}

{#if recent.length}
	<h2 class="mt-10 text-sm font-semibold tracking-wide text-stone-500 uppercase">In progress</h2>
	<ul class="mt-2 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
		{#each recent as r (r.setNum)}
			<li>
				<a
					class="flex items-center justify-between px-3 py-3"
					href={resolve('/set/[setNum]', { setNum: r.setNum })}
				>
					<span>
						<span class="font-medium">{r.name}</span> <span class="text-stone-500">{r.setNum}</span>
					</span>
					<span class="tabular-nums">{r.percent}%</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

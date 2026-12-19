<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { buildChecklist, summarise } from '$lib/checklist';
	import { resolveApiKey } from '$lib/api-key';
	import { forgetSet, recentSets } from '$lib/db';
	import { normaliseSetNumber } from '$lib/rebrickable';
	import Icon from '$lib/components/Icon.svelte';
	import PartImage from '$lib/components/PartImage.svelte';

	type Recent = {
		setNum: string;
		name: string;
		imgUrl: string | null;
		percent: number;
		started: boolean;
	};

	let input = $state('');
	let error = $state('');
	let hasKey = $state(true);
	let recent = $state<Recent[]>([]);

	onMount(async () => {
		hasKey = Boolean(await resolveApiKey());
		recent = (await recentSets()).map(({ set, lines, check }) => ({
			setNum: set.setNum,
			name: set.name,
			imgUrl: set.imgUrl,
			percent: summarise(buildChecklist(lines, check?.counts ?? {})).percent,
			started: Object.values(check?.counts ?? {}).some((n) => n > 0)
		}));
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

	async function forget(r: Recent) {
		if (
			!confirm(`Remove ${r.name} (${r.setNum}) from your sets? Its counts and photos are deleted.`)
		)
			return;
		await forgetSet(r.setNum);
		recent = recent.filter((x) => x.setNum !== r.setNum);
	}
</script>

<p class="mt-6 label">Set check</p>
<h1 class="mt-1 text-3xl font-semibold tracking-tight">Is this set complete?</h1>
<p class="mt-2 text-sm leading-6 text-soft">
	Enter the set number. You'll get its official parts list to count against, then a report you can
	print showing what's there and what's missing.
</p>

{#if !hasKey}
	<p class="mt-4 rounded-md border border-accent/40 bg-accent-wash p-3 text-sm">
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
		class="min-w-0 flex-1 field font-mono text-lg"
	/>
	<button class="btn-primary" type="submit"> Check </button>
</form>
{#if error}<p class="mt-2 text-sm text-accent">{error}</p>{/if}

{#if recent.length}
	<h2 class="mt-10 mb-3 label">Your sets</h2>
	<ul class="divide-y divide-line card">
		{#each recent as r (r.setNum)}
			<li class="flex items-center">
				<a
					class="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3"
					href={resolve('/set/[setNum]', { setNum: r.setNum })}
				>
					<PartImage src={r.imgUrl} class="h-10 w-14" />
					<span class="min-w-0 flex-1">
						<span class="block truncate font-semibold">{r.name}</span>
						<span class="block font-mono text-sm text-muted">{r.setNum}</span>
					</span>
					<span
						class="font-mono text-sm {r.percent === 100
							? 'text-accent'
							: r.started
								? 'text-soft'
								: 'text-muted'}"
					>
						{r.started ? `${r.percent}%` : 'Not started'}
					</span>
				</a>
				<button
					class="px-3 py-3 text-muted"
					aria-label="Remove {r.name} from your sets"
					onclick={() => forget(r)}
				>
					<Icon name="trash" class="size-4" />
				</button>
			</li>
		{/each}
	</ul>
{/if}

<script lang="ts">
	import { onMount } from 'svelte';
	import { getApiKey, setApiKey } from '$lib/db';

	let key = $state('');
	let saved = $state(false);

	onMount(async () => {
		key = await getApiKey();
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		await setApiKey(key);
		saved = true;
	}
</script>

<h1 class="text-2xl font-bold">Settings</h1>

<form class="mt-6" onsubmit={save}>
	<label class="block font-medium" for="key">Rebrickable API key</label>
	<p class="mt-1 text-sm text-stone-600">
		Set inventories come from Rebrickable. Create a free account, then copy the key from your
		account's Settings → API page. The key is stored only in this browser and sent only to
		Rebrickable.
	</p>
	<input
		id="key"
		bind:value={key}
		oninput={() => (saved = false)}
		autocomplete="off"
		spellcheck="false"
		class="mt-3 w-full rounded-lg border border-stone-300 bg-white px-3 py-3 font-mono text-sm"
	/>
	<button class="mt-3 rounded-lg bg-stone-900 px-5 py-3 font-semibold text-white" type="submit">
		Save
	</button>
	{#if saved}<span class="ml-3 text-sm text-green-700">Saved</span>{/if}
</form>

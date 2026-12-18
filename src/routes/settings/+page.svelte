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

<p class="mt-6 label">Admin</p>
<h1 class="mt-1 text-3xl font-semibold tracking-tight">Settings</h1>

<form class="mt-6" onsubmit={save}>
	<label class="block label" for="key">Rebrickable API key</label>
	<p class="mt-2 text-sm leading-6 text-soft">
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
		class="mt-3 w-full field font-mono text-sm"
	/>
	<button class="mt-3 btn-primary w-full" type="submit"> Save </button>
	{#if saved}<p class="mt-2 text-sm font-semibold text-accent">Saved</p>{/if}
</form>

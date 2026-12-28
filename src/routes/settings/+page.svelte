<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { BUILT_IN_API_KEY } from '$lib/api-key';
	import { getSavedApiKey, setSavedApiKey } from '$lib/db';

	const hasBuiltIn = BUILT_IN_API_KEY !== '';

	let key = $state('');
	let saved = $state(false);

	onMount(async () => {
		key = await getSavedApiKey();
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		await setSavedApiKey(key);
		saved = true;
	}
</script>

<p class="mt-6 label">Admin</p>
<h1 class="mt-1 text-3xl font-semibold tracking-tight">Settings</h1>

<form class="mt-6" onsubmit={save}>
	<label class="block label" for="key">
		{hasBuiltIn ? 'Your own Rebrickable API key (optional)' : 'Rebrickable API key'}
	</label>
	<p class="mt-2 text-sm leading-6 text-soft">
		{#if hasBuiltIn}
			This site already has a key, so you don't need one. To use your own instead, paste it here.
			Leave it blank to use the site's key.
		{:else}
			Set inventories come from Rebrickable. Create a free account, then copy the key from your
			account's Settings → API page.
		{/if}
		A key saved here stays in this browser and is sent only to Rebrickable.
	</p>
	<input
		id="key"
		bind:value={key}
		oninput={() => (saved = false)}
		autocomplete="off"
		spellcheck="false"
		class="mt-3 w-full field font-mono text-sm"
	/>
	<button class="mt-3 btn-primary w-full" type="submit">Save</button>
	{#if saved}<p class="mt-2 text-sm font-semibold text-accent">Saved</p>{/if}
</form>

<a class="mt-10 flex items-center justify-between card px-4 py-3" href={resolve('/lab')}>
	<span>
		<span class="block font-semibold">Experiments</span>
		<span class="block text-sm text-muted">Tests for better piece finding and shortlists</span>
	</span>
	<span class="text-muted" aria-hidden="true">›</span>
</a>

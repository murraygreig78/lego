<script lang="ts">
	import './layout.css';
	import { page } from '$app/state';
	import { APP_NAME } from '$lib/app';
	import Nav from '$lib/components/Nav.svelte';

	let { children } = $props();

	const isReport = $derived(page.route.id === '/set/[setNum]/report');
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

{#if isReport}
	{@render children()}
{:else}
	<main class="mx-auto min-h-dvh max-w-lg px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-24">
		{@render children()}
	</main>
	<Nav />
{/if}

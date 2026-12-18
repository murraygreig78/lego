<script lang="ts">
	import './layout.css';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { APP_NAME } from '$lib/app';

	let { children } = $props();

	const isReport = $derived(page.url.pathname.endsWith('/report'));
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

{#if isReport}
	{@render children()}
{:else}
	<header class="no-print mx-auto flex max-w-2xl items-center justify-between px-4 pt-4">
		<a href={resolve('/')} class="text-lg font-bold tracking-tight">{APP_NAME}</a>
		<a href={resolve('/settings')} class="text-sm text-stone-600 underline">Settings</a>
	</header>
	<main class="mx-auto max-w-2xl px-4 pt-4 pb-24">
		{@render children()}
	</main>
{/if}

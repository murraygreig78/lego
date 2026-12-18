<script lang="ts">
	let { src, class: className = '' }: { src: string | null; class?: string } = $props();
	let failed = $state(false);
</script>

{#if src && !failed}
	<img
		{src}
		alt=""
		loading="lazy"
		class="shrink-0 object-contain {className}"
		onerror={() => (failed = true)}
	/>
{:else}
	<span class="shrink-0 rounded bg-stone-100 {className}"></span>
{/if}

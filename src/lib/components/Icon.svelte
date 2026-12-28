<script lang="ts">
	export type IconName =
		'sets' | 'settings' | 'back' | 'print' | 'download' | 'close' | 'camera' | 'trash';

	let { name, class: className = 'h-5 w-5' }: { name: IconName; class?: string } = $props();
</script>

<!-- Line icons in the fitness app's style: 24px grid, 1.8 stroke, round caps. -->
<svg
	class={className}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	{#if name === 'sets'}
		<rect x="3" y="10" width="18" height="10" rx="1" />
		<rect x="6" y="6" width="4" height="4" rx="0.5" />
		<rect x="14" y="6" width="4" height="4" rx="0.5" />
	{:else if name === 'settings'}
		<circle cx="12" cy="12" r="3" />
		<path
			d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
		/>
	{:else if name === 'back'}
		<path d="M15 18l-6-6 6-6" />
	{:else if name === 'print'}
		<path d="M6 9V3h12v6" />
		<rect x="3" y="9" width="18" height="8" rx="1" />
		<path d="M6 14h12v7H6z" />
	{:else if name === 'close'}
		<path d="M6 6l12 12" />
		<path d="M18 6L6 18" />
	{:else if name === 'camera'}
		<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
		<circle cx="12" cy="13.5" r="3.5" />
	{:else if name === 'trash'}
		<path d="M4 7h16" />
		<path d="M9 7V4h6v3" />
		<path d="M6 7l1 13h10l1-13" />
	{:else if name === 'download'}
		<path d="M12 3v12" />
		<path d="M7 10l5 5 5-5" />
		<path d="M4 21h16" />
	{/if}
</svg>

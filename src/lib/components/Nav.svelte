<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon, { type IconName } from '$lib/components/Icon.svelte';

	const items: { href: '/' | '/settings'; label: string; icon: IconName }[] = [
		{ href: '/', label: 'Sets', icon: 'sets' },
		{ href: '/settings', label: 'Settings', icon: 'settings' }
	];

	function active(href: string): boolean {
		const id = page.route.id ?? '';
		return href === '/' ? id === '/' || id.startsWith('/set/') : id === href;
	}
</script>

<nav
	class="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/95 backdrop-blur-md"
	style="padding-bottom: env(safe-area-inset-bottom)"
>
	<ul class="mx-auto grid max-w-lg grid-cols-2">
		{#each items as item (item.href)}
			<li>
				<a
					href={resolve(item.href)}
					aria-label={item.label}
					aria-current={active(item.href) ? 'page' : undefined}
					class="flex min-h-14 items-center justify-center {active(item.href)
						? 'text-accent'
						: 'text-muted'}"
				>
					<Icon name={item.icon} class="h-6 w-6" />
				</a>
			</li>
		{/each}
	</ul>
</nav>

<script lang="ts">
	import { resolve } from '$app/paths';
	import Icon from '$lib/components/Icon.svelte';
</script>

<a
	class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-soft"
	href={resolve('/settings')}
>
	<Icon name="back" class="size-4" /> Settings
</a>
<p class="mt-4 label">Experiments</p>
<h1 class="mt-1 text-3xl font-semibold tracking-tight">Tests for the next version</h1>
<p class="mt-2 text-sm leading-6 text-soft">
	These measure how well better piece finding and shortlisting would work on this phone. They don't
	change your sets or counts, and no photos are uploaded.
</p>

<ul class="mt-6 divide-y divide-line card">
	<li>
		<a class="block px-4 py-3" href={resolve('/lab/segment')}>
			<span class="block font-semibold">Finding pieces</span>
			<span class="block text-sm text-muted">
				Runs a small AI model on a photo and times it. Downloads up to about 40 MB the first time.
			</span>
		</a>
	</li>
	<li>
		<a class="block px-4 py-3" href={resolve('/lab/shortlist')}>
			<span class="block font-semibold">Shortlist accuracy</span>
			<span class="block text-sm text-muted">
				Checks where the right part lands when ranked by colour and size, using pieces you have
				already assigned.
			</span>
		</a>
	</li>
</ul>

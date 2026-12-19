<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	import PartImage from '$lib/components/PartImage.svelte';

	type Part = {
		imgUrl: string | null;
		partName: string;
		partNum: string;
		colorName: string;
		colorRgb: string;
	};

	let { part, class: className = '' }: { part: Part; class?: string } = $props();

	let dialog = $state<HTMLDialogElement>();

	function open() {
		dialog?.showModal();
	}

	function close() {
		dialog?.close();
	}

	// A tap on the dimmed backdrop lands on the <dialog> itself, not its contents.
	function onBackdrop(event: MouseEvent) {
		if (event.target === dialog) close();
	}
</script>

{#if part.imgUrl}
	<button
		type="button"
		class="shrink-0 cursor-zoom-in rounded-sm"
		aria-label="Show a larger picture of {part.partName}"
		onclick={open}
	>
		<PartImage src={part.imgUrl} class={className} />
	</button>

	<dialog
		bind:this={dialog}
		class="m-auto w-[min(92vw,28rem)] rounded-lg border border-line bg-panel p-0 text-body backdrop:bg-body/60"
		aria-label={part.partName}
		onclick={onBackdrop}
	>
		<div class="flex items-start gap-3 border-b border-line p-4">
			<div class="min-w-0 flex-1">
				<p class="leading-snug font-semibold">{part.partName}</p>
				<p class="mt-1 flex items-center gap-2 text-sm text-muted">
					<span
						class="inline-block size-3 shrink-0 rounded-sm border border-line-strong"
						style="background:#{part.colorRgb}"
					></span>
					{part.colorName} · <span class="font-mono">{part.partNum}</span>
				</p>
			</div>
			<button
				type="button"
				class="-m-1 rounded-md p-1 text-soft"
				aria-label="Close"
				onclick={close}
			>
				<Icon name="close" class="size-6" />
			</button>
		</div>
		<img
			src={part.imgUrl}
			alt={part.partName}
			class="block aspect-square w-full bg-panel object-contain p-4"
		/>
	</dialog>
{:else}
	<PartImage src={null} class={className} />
{/if}

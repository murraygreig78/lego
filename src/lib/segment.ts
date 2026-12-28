/**
 * Runs a small Segment Anything model (SlimSAM) on a photo, on the phone. The library is passed
 * in, so the browser page and a Node check run exactly the same code.
 *
 * The model downloads from Hugging Face the first time (about 14 MB, or 21 MB for the graphics
 * chip version) and the browser caches it. Photos never leave the device.
 */
import type * as Transformers from '@huggingface/transformers';
import { maskFromLogits, type Mask, type Point } from './masks';

type Lib = typeof Transformers;

export const MODEL_ID = 'Xenova/slimsam-77-uniform';

/**
 * 'webgpu' uses the phone's graphics chip; 'wasm' runs on its processor. 'cpu' is the Node
 * equivalent of 'wasm', for checks outside the browser.
 */
export type Device = 'webgpu' | 'wasm' | 'cpu';

/**
 * The parts of the SAM processor used here. The library types its processors generically, so
 * the SAM-specific methods are declared by hand (checked against a real run of the library).
 */
type SamProcessor = {
	(image: Transformers.RawImage): Promise<{
		pixel_values: Transformers.Tensor;
		original_sizes: [number, number][];
		reshaped_input_sizes: [number, number][];
	}>;
	reshape_input_points(
		points: number[][][][],
		originalSizes: [number, number][],
		reshapedSizes: [number, number][]
	): Transformers.Tensor;
	image_processor: {
		add_input_labels(labels: number[][], points: Transformers.Tensor): Transformers.Tensor;
	};
};

export type Loaded = {
	device: Device;
	model: Transformers.SamModel;
	processor: SamProcessor;
	loadMs: number;
};

export type LoadProgress = { file: string; loaded: number; total: number };

export async function loadModel(
	lib: Lib,
	device: Device,
	onProgress?: (p: LoadProgress) => void
): Promise<Loaded> {
	const start = performance.now();
	const progress_callback = (info: Transformers.ProgressInfo) => {
		if (info.status === 'progress' && onProgress) {
			onProgress({ file: info.file, loaded: info.loaded, total: info.total });
		}
	};
	const model = (await lib.SamModel.from_pretrained(MODEL_ID, {
		device,
		// Quantised weights are smallest for the processor; graphics chips handle half precision.
		dtype: device === 'webgpu' ? 'fp16' : 'q8',
		progress_callback
	})) as Transformers.SamModel;
	const processor = (await lib.AutoProcessor.from_pretrained(MODEL_ID, {
		progress_callback
	})) as unknown as SamProcessor;
	return { device, model, processor, loadMs: performance.now() - start };
}

export type Segmentation = {
	encodeMs: number;
	decodeMs: number;
	prompts: number;
	/** The best of the model's three masks for each prompt, before any cleanup. */
	masks: Mask[];
	/** Valid mask grid size (cells across and down). */
	gridW: number;
	gridH: number;
};

/**
 * Encodes the image once, then asks for a mask at each point, `batch` points at a time.
 * Points are in the image's pixels.
 */
export async function segmentImage(
	loaded: Loaded,
	image: Transformers.RawImage,
	points: Point[],
	{ batch = 16, onProgress }: { batch?: number; onProgress?: (done: number) => void } = {}
): Promise<Segmentation> {
	const { model, processor } = loaded;
	const t0 = performance.now();
	const inputs = await processor(image);
	const embeddings = await model.get_image_embeddings(inputs);
	const encodeMs = performance.now() - t0;

	// The model pads the image to a square; masks come back on a 256-cell grid of that square.
	const [rh, rw] = inputs.reshaped_input_sizes[0];
	const masks: Mask[] = [];
	let gridW = 0;
	let gridH = 0;
	const t1 = performance.now();
	for (let i = 0; i < points.length; i += batch) {
		const group = points.slice(i, i + batch).map((p) => [p]);
		const input_points = processor.reshape_input_points(
			[group],
			inputs.original_sizes,
			inputs.reshaped_input_sizes
		);
		const input_labels = processor.image_processor.add_input_labels(
			group.map(() => [1]),
			input_points
		);
		const out = await model({ ...embeddings, input_points, input_labels });
		const [, count, options, stride] = out.pred_masks.dims as number[];
		const logits = out.pred_masks.data as Float32Array;
		const scores = out.iou_scores.data as Float32Array;
		const padded = Math.max(rh, rw);
		gridW = Math.round((rw / padded) * stride);
		gridH = Math.round((rh / padded) * stride);
		for (let p = 0; p < count; p++) {
			let best = 0;
			for (let m = 1; m < options; m++)
				if (scores[p * options + m] > scores[p * options + best]) best = m;
			const mask = maskFromLogits(
				logits,
				(p * options + best) * stride * stride,
				stride,
				gridW,
				gridH,
				scores[p * options + best]
			);
			if (mask) masks.push(mask);
		}
		onProgress?.(Math.min(points.length, i + batch));
	}
	return {
		encodeMs,
		decodeMs: performance.now() - t1,
		prompts: points.length,
		masks,
		gridW,
		gridH
	};
}

// Runs Depth Anything V2 (small) off the main thread. Model (~27 MB, q8) is fetched from the
// Hugging Face hub on first use and cached by the browser.
// shortcut: WASM + q8 only; try device 'webgpu' (fp16) when inference time starts to matter.
import { pipeline, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

let estimator = null;

async function getEstimator() {
  estimator ??= pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress' && p.file?.endsWith('.onnx')) self.postMessage({ type: 'progress', progress: p.progress });
    },
  });
  return estimator;
}

self.onmessage = async ({ data: { id, pixels, width, height } }) => {
  try {
    const run = await getEstimator();
    const { depth } = await run(new RawImage(pixels, width, height, 4));
    // depth: 1-channel uint8 at input size, larger = nearer
    self.postMessage({ type: 'depth', id, depth: { data: depth.data, width: depth.width, height: depth.height } }, [depth.data.buffer]);
  } catch (err) {
    estimator = null; // allow a retry on the next image
    self.postMessage({ type: 'error', id, message: String(err?.message ?? err) });
  }
};

import { parentPort } from 'node:worker_threads';
import * as ort from 'onnxruntime-web';

// One small model (U²-Net-p, Apache-2.0) finds the product in a 320×320 copy of the photo.
// It runs as WebAssembly, so it needs no native library in the Alpine image.
ort.env.wasm.numThreads = 1;
const size = 320;
let session: Promise<ort.InferenceSession> | undefined;

parentPort!.on('message', (job: { id: number; model: string; input: Float32Array }) => {
  void (async () => {
    try {
      session ??= ort.InferenceSession.create(job.model, { executionProviders: ['wasm'] });
      const ready = await session;
      const result = await ready.run({
        [ready.inputNames[0]!]: new ort.Tensor('float32', job.input, [1, 3, size, size]),
      });
      const mask = Float32Array.from(result[ready.outputNames[0]!]!.data as Float32Array);
      parentPort!.postMessage({ id: job.id, mask });
    } catch {
      session = undefined;
      parentPort!.postMessage({ id: job.id });
    }
  })();
});

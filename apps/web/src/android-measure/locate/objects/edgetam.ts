import * as ort from 'onnxruntime-web/webgpu';
import { normalised, shareAbove } from './pixels';
import { message, type Box, type ObjectUrls } from './types';

const SIZE = 1024;
const PROVIDERS = ['webgpu', 'wasm'] as const;

const absolute = (url: string) => new URL(url, self.location.href).href;

async function sessions(urls: ObjectUrls, provider: (typeof PROVIDERS)[number]) {
  const open = (model: string, data: string, name: string) =>
    ort.InferenceSession.create(absolute(model), {
      executionProviders: [provider],
      externalData: [{ path: name, data: absolute(data) }],
    });
  const encoder = await open(
    urls.edgetamEncoder,
    urls.edgetamEncoderData,
    'vision_encoder.onnx_data',
  );
  const decoder = await open(
    urls.edgetamDecoder,
    urls.edgetamDecoderData,
    'prompt_encoder_mask_decoder.onnx_data',
  );
  return { encoder, decoder };
}

async function open(urls: ObjectUrls) {
  const failures: string[] = [];
  for (const provider of PROVIDERS) {
    try {
      const made = await sessions(urls, provider);
      const how = failures.length ? `${provider} (${failures.join('; ')})` : provider;
      return { ...made, how };
    } catch (error) {
      failures.push(`${provider}: ${message(error)}`);
    }
  }
  throw new Error(failures.join('; '));
}

async function tensorOf(image: ImageData, canvas: OffscreenCanvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2D canvas in the worker');
  const bitmap = await createImageBitmap(image);
  context.drawImage(bitmap, 0, 0, SIZE, SIZE);
  bitmap.close();
  const rgba = context.getImageData(0, 0, SIZE, SIZE).data;
  return new ort.Tensor('float32', normalised(rgba, SIZE), [1, 3, SIZE, SIZE]);
}

export async function loadEdgetam(urls: ObjectUrls) {
  ort.env.wasm.numThreads = 1;
  const { encoder, decoder, how } = await open(urls);
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  return {
    how,
    async run(image: ImageData, [x, y, width, height]: Box) {
      let from = performance.now();
      const pixels = await tensorOf(image, canvas);
      const prepMs = performance.now() - from;
      from = performance.now();
      const encoded = await encoder.run({ [encoder.inputNames[0] ?? 'pixel_values']: pixels });
      const encoderMs = performance.now() - from;
      const corners = [x, y, x + width, y + height].map((value) => value * SIZE);
      const feeds: Record<string, ort.Tensor> = {};
      for (const name of decoder.inputNames) {
        const embedded = encoded[name];
        if (embedded) feeds[name] = embedded;
      }
      feeds.input_points = new ort.Tensor('float32', Float32Array.from(corners), [1, 1, 2, 2]);
      feeds.input_labels = new ort.Tensor('int64', BigInt64Array.from([2n, 3n]), [1, 1, 2]);
      feeds.input_boxes = new ort.Tensor('float32', Float32Array.from(corners), [1, 1, 4]);
      from = performance.now();
      const result = await decoder.run(feeds);
      const decoderMs = performance.now() - from;
      const masks = result.pred_masks;
      const plane = masks ? (masks.dims.at(-1) ?? 0) * (masks.dims.at(-2) ?? 0) : 0;
      const coverage = masks ? shareAbove(masks.data as Float32Array, 0, plane) : null;
      return { prepMs, encoderMs, decoderMs, coverage };
    },
  };
}

export type Edgetam = Awaited<ReturnType<typeof loadEdgetam>>;

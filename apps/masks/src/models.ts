import path from 'node:path';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import type { Box, Embedder, Masker } from './appearance';
import { planes } from './picture';

const MASK_SIDE = 1024;
const VECTOR_SIDE = 224;
const VECTOR_LENGTH = 384;
const INSIDE = 1n;

const options = (threads: number): InferenceSession.SessionOptions => ({
  executionProviders: ['cpu'],
  intraOpNumThreads: threads,
  interOpNumThreads: 1,
  graphOptimizationLevel: 'all',
  enableCpuMemArena: false,
  enableMemPattern: false,
});

const floats = (values: readonly number[] | Float32Array, dims: readonly number[]) =>
  new Tensor('float32', Float32Array.from(values), dims);

function output(results: InferenceSession.OnnxValueMapType, name: string) {
  const value = results[name];
  if (!(value instanceof Tensor) || !(value.data instanceof Float32Array))
    throw new Error(`the model gives no ${name}`);
  return { data: value.data, dims: value.dims };
}

export function prompt([x, y, width, height]: Box) {
  const corners = [x, y, x + width, y + height].map((share) => share * MASK_SIDE);
  const centre = [x + width / 2, y + height / 2].map((share) => share * MASK_SIDE);
  return {
    input_points: floats(centre, [1, 1, 1, 2]),
    input_labels: new Tensor('int64', BigInt64Array.from([INSIDE]), [1, 1, 1]),
    input_boxes: floats(corners, [1, 1, 4]),
  };
}

export function bestMask(
  scores: Float32Array,
  masks: { data: Float32Array; dims: readonly number[] },
) {
  const height = masks.dims.at(-2) ?? 0;
  const width = masks.dims.at(-1) ?? 0;
  const confidence = Math.max(...scores);
  const from = scores.indexOf(confidence) * width * height;
  const values = masks.data.subarray(from, from + width * height);
  return { width, height, confidence, inside: Uint8Array.from(values, (value) => +(value > 0)) };
}

async function masker(folder: string, threads: number): Promise<Masker> {
  const open = (file: string) => InferenceSession.create(path.join(folder, file), options(threads));
  const encoder = await open('vision_encoder.onnx');
  const decoder = await open('prompt_encoder_mask_decoder.onnx');
  return {
    name: 'edgetam',
    async mask(picture, box) {
      const pixels = await planes(picture, MASK_SIDE);
      const features = await encoder.run({
        pixel_values: new Tensor('float32', pixels, [1, 3, MASK_SIDE, MASK_SIDE]),
      });
      const results = await decoder.run({ ...features, ...prompt(box) });
      return bestMask(output(results, 'iou_scores').data, output(results, 'pred_masks'));
    },
  };
}

async function embedder(folder: string, threads: number): Promise<Embedder> {
  const model = await InferenceSession.create(
    path.join(folder, 'dinov2_small_int8.onnx'),
    options(threads),
  );
  return {
    name: 'dinov2-small-int8',
    async embed(picture) {
      const pixels = await planes(picture, VECTOR_SIDE);
      const results = await model.run({
        pixel_values: new Tensor('float32', pixels, [1, 3, VECTOR_SIDE, VECTOR_SIDE]),
      });
      return output(results, 'last_hidden_state').data.slice(0, VECTOR_LENGTH);
    },
  };
}

export function checkedQuiet(environment: NodeJS.ProcessEnv) {
  if (environment.ORT_DISABLE_TELEMETRY !== '1')
    throw new Error('ONNX Runtime would send telemetry: start with ORT_DISABLE_TELEMETRY=1');
}

export async function loadModels(folder: string, threads: number) {
  checkedQuiet(process.env);
  return { masker: await masker(folder, threads), embedder: await embedder(folder, threads) };
}

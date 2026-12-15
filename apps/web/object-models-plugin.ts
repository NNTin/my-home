import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { ensureModel, type Download } from './hand-landmarker-plugin';

export const OBJECT_MODELS = 'virtual:object-models';

const MEDIAPIPE = 'https://storage.googleapis.com/mediapipe-models';
const EDGETAM =
  'https://huggingface.co/onnx-community/EdgeTAM-ONNX/resolve/9c77c7bff7fd0f3079585fa17af7f730ddc531ed/onnx';

export interface Pinned {
  url: string;
  sha256: string;
  asset: string;
  ext: string;
}

export const PINNED = {
  detector: {
    url: `${MEDIAPIPE}/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite`,
    sha256: '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993',
    asset: 'object-detector',
    ext: '.tflite',
  },
  segmenter: {
    url: `${MEDIAPIPE}/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite`,
    sha256: 'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25',
    asset: 'object-segmenter',
    ext: '.tflite',
  },
  embedder: {
    url: `${MEDIAPIPE}/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite`,
    sha256: 'bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40',
    asset: 'object-embedder',
    ext: '.tflite',
  },
  edgetamEncoder: {
    url: `${EDGETAM}/vision_encoder.onnx`,
    sha256: 'ed068218eba96760fe02d04ce899c449660ac813a088d80ed7f42c8bb01e7cec',
    asset: 'edgetam-encoder-graph',
    ext: '.onnx',
  },
  edgetamEncoderData: {
    url: `${EDGETAM}/vision_encoder.onnx_data`,
    sha256: '21e75dba7077dfcb53e8c9a6e99977156f2240ff3f1f9cddc43d66aa1ecb528e',
    asset: 'edgetam-encoder-weights',
    ext: '.bin',
  },
  edgetamDecoder: {
    url: `${EDGETAM}/prompt_encoder_mask_decoder.onnx`,
    sha256: 'd3668299ec3edf70fbb139ec642b54bf3d4be453fd1b688a6b5938e0856fe546',
    asset: 'edgetam-decoder-graph',
    ext: '.onnx',
  },
  edgetamDecoderData: {
    url: `${EDGETAM}/prompt_encoder_mask_decoder.onnx_data`,
    sha256: 'dfa2125e30d08d388732f20c18fb63ab0f0f590cd270eb307f0c2b65919d1be8',
    asset: 'edgetam-decoder-weights',
    ext: '.bin',
  },
} as const satisfies Record<string, Pinned>;

export const PACKAGED = {
  visionLoader: {
    from: '@mediapipe/tasks-vision/vision_wasm_module_internal.js',
    asset: 'vision-worker-loader',
    ext: '.js',
    type: 'text/javascript',
  },
  visionBinary: {
    from: '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm',
    asset: 'vision-worker-wasm',
    ext: '.wasm',
    type: 'application/wasm',
  },
} as const;

export type ObjectModelName = keyof typeof PINNED | keyof typeof PACKAGED;

const NAMES = [...Object.keys(PINNED), ...Object.keys(PACKAGED)] as ObjectModelName[];
const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CACHE = path.join(here, 'node_modules/.cache/object-models');
const DEV_PREFIX = '/@my-home/object-models/';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export function moduleSource(urls: readonly (readonly [ObjectModelName, string])[]): string {
  return `export default ${JSON.stringify(Object.fromEntries(urls))};`;
}

const isPinned = (name: ObjectModelName): name is keyof typeof PINNED => name in PINNED;

export function objectModels({
  cacheDir = DEFAULT_CACHE,
  download,
}: { cacheDir?: string; download?: Download } = {}): Plugin {
  const require = createRequire(import.meta.url);
  let base = '/';
  let build = false;
  const bytesOf = async (name: ObjectModelName): Promise<Uint8Array> => {
    if (!isPinned(name))
      return new Uint8Array(await readFile(require.resolve(PACKAGED[name].from)));
    const { url, sha256: expected } = PINNED[name];
    return ensureModel(cacheDir, download, url, expected);
  };
  const typeOf = (name: ObjectModelName) =>
    isPinned(name) ? 'application/octet-stream' : PACKAGED[name].type;
  return {
    name: 'my-home:object-models',
    configResolved(config) {
      base = config.base;
      build = config.command === 'build';
    },
    configureServer(server) {
      for (const name of NAMES)
        server.middlewares.use(`${DEV_PREFIX}${name}`, (_req, res, next) => {
          bytesOf(name).then((bytes) => {
            res.setHeader('Content-Type', typeOf(name));
            res.end(bytes);
          }, next);
        });
    },
    resolveId(id) {
      return id === OBJECT_MODELS ? `\0${OBJECT_MODELS}` : undefined;
    },
    async load(id) {
      if (id !== `\0${OBJECT_MODELS}`) return undefined;
      const urls: [ObjectModelName, string][] = [];
      for (const name of NAMES) {
        if (!build) {
          urls.push([name, `${DEV_PREFIX}${name}`]);
          continue;
        }
        const source = await bytesOf(name);
        const { asset, ext } = isPinned(name) ? PINNED[name] : PACKAGED[name];
        const fileName = `assets/${asset}-${sha256(source).slice(0, 8)}${ext}`;
        this.emitFile({ type: 'asset', fileName, source });
        urls.push([name, `${base}${fileName}`]);
      }
      return moduleSource(urls);
    },
  };
}

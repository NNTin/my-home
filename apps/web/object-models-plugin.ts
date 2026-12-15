import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { ensureModel, type Download } from './hand-landmarker-plugin';

export const OBJECT_MODELS = 'virtual:object-models';

const MEDIAPIPE = 'https://storage.googleapis.com/mediapipe-models';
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
  detectorInt8: {
    url: `${MEDIAPIPE}/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite`,
    sha256: '0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb',
    asset: 'object-int8-detector',
    ext: '.tflite',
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

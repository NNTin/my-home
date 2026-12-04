import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

export const HAND_LANDMARKER = 'virtual:hand-landmarker';
export const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
export const MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';

const DEV = {
  model: '/@my-home/hand-landmarker.task',
  wasmLoader: '/@my-home/vision-wasm-loader.js',
  wasmBinary: '/@my-home/vision-wasm.wasm',
};

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CACHE = path.join(here, 'node_modules/.cache/hand-landmarker');

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export type Download = (url: string) => Promise<Uint8Array>;

const fetchBytes: Download = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};

export async function ensureModel(
  cacheDir = DEFAULT_CACHE,
  download: Download = fetchBytes,
  url = MODEL_URL,
  expected = MODEL_SHA256,
): Promise<Uint8Array> {
  const file = path.join(cacheDir, `hand_landmarker-${expected.slice(0, 16)}.task`);
  try {
    const kept = new Uint8Array(await readFile(file));
    if (sha256(kept) === expected) return kept;
  } catch {
    await mkdir(cacheDir, { recursive: true });
  }
  const fetched = await download(url);
  const actual = sha256(fetched);
  if (actual !== expected)
    throw new Error(`${url} has SHA-256 ${actual}, not the pinned ${expected}`);
  await mkdir(cacheDir, { recursive: true });
  const partial = `${file}.${process.pid}.part`;
  await writeFile(partial, fetched);
  await rename(partial, file);
  return fetched;
}

export function wasmFiles(): { loader: string; binary: string } {
  const require = createRequire(import.meta.url);
  return {
    loader: require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.js'),
    binary: require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.wasm'),
  };
}

export function moduleSource(urls: { model: string; wasmLoader: string; wasmBinary: string }) {
  return `export const model = ${JSON.stringify(urls.model)}, wasmLoader = ${JSON.stringify(urls.wasmLoader)}, wasmBinary = ${JSON.stringify(urls.wasmBinary)};`;
}

export function handLandmarker({
  cacheDir = DEFAULT_CACHE,
  download = fetchBytes,
}: { cacheDir?: string; download?: Download } = {}): Plugin {
  let base = '/';
  let build = false;
  return {
    name: 'my-home:hand-landmarker',
    configResolved(config) {
      base = config.base;
      build = config.command === 'build';
    },
    configureServer(server) {
      const files = wasmFiles();
      const serve = (url: string, type: string, body: () => Promise<Uint8Array>) =>
        server.middlewares.use(url, (_req, res, next) => {
          body().then((bytes) => {
            res.setHeader('Content-Type', type);
            res.end(bytes);
          }, next);
        });
      serve(DEV.model, 'application/octet-stream', () => ensureModel(cacheDir, download));
      serve(DEV.wasmLoader, 'text/javascript', async () => readFile(files.loader));
      serve(DEV.wasmBinary, 'application/wasm', async () => readFile(files.binary));
    },
    resolveId(id) {
      return id === HAND_LANDMARKER ? `\0${HAND_LANDMARKER}` : undefined;
    },
    async load(id) {
      if (id !== `\0${HAND_LANDMARKER}`) return undefined;
      if (!build) return moduleSource(DEV);
      const files = wasmFiles();
      const emit = (prefix: string, ext: string, source: Uint8Array) => {
        const fileName = `assets/${prefix}-${sha256(source).slice(0, 8)}${ext}`;
        this.emitFile({ type: 'asset', fileName, source });
        return `${base}${fileName}`;
      };
      return moduleSource({
        model: emit('hand-landmarker', '.task', await ensureModel(cacheDir, download)),
        wasmLoader: emit('vision-wasm-loader', '.js', new Uint8Array(await readFile(files.loader))),
        wasmBinary: emit('vision-wasm', '.wasm', new Uint8Array(await readFile(files.binary))),
      });
    },
  };
}

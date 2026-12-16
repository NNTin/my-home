import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import type { Embedder } from '../src/appearance';
import { planes } from '../src/picture';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const SIDE = 224;
const ORIGIN = 'http://eval.local';

export interface Closable extends Embedder {
  close(): Promise<void>;
}

export async function megadescriptor(file: string, threads: number): Promise<Closable> {
  const model = await InferenceSession.create(file, {
    executionProviders: ['cpu'],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
  });
  return {
    name: 'megadescriptor-t-224',
    async embed(picture) {
      const pixels = await planes(picture, SIDE);
      const results = await model.run({
        pixel_values: new Tensor('float32', pixels, [1, 3, SIDE, SIDE]),
      });
      const out = results.embedding;
      if (!(out instanceof Tensor) || !(out.data instanceof Float32Array))
        throw new Error('MegaDescriptor gives no embedding');
      return out.data;
    },
    close: () => model.release(),
  };
}

interface PageEmbedder {
  embed(image: unknown): { embeddings: { floatEmbedding?: number[] }[] };
}

interface PageGlobals {
  embedder: PageEmbedder;
  ImageData: new (data: Uint8ClampedArray, width: number, height: number) => unknown;
}

interface VisionModule {
  ImageEmbedder: {
    createFromOptions(fileset: object, options: object): Promise<PageEmbedder>;
  };
}

interface PlaywrightModule {
  chromium: {
    launch(options: object): Promise<{
      newPage(): Promise<PlaywrightPage>;
      close(): Promise<void>;
    }>;
  };
}

interface PlaywrightPage {
  route(url: string, handler: (route: PlaywrightRoute) => Promise<void>): Promise<void>;
  goto(url: string): Promise<unknown>;
  evaluate<T, A>(run: (arg: A) => T | Promise<T>, arg: A): Promise<T>;
}

interface PlaywrightRoute {
  request(): { url(): string };
  fulfill(response: { status?: number; body: Buffer | string; contentType: string }): Promise<void>;
}

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream',
  '.html': 'text/html',
};

export async function mediapipe(model: string, name: string): Promise<Closable> {
  const playwright = createRequire(path.join(ROOT, '.claude/skills/package.json'))(
    'playwright',
  ) as PlaywrightModule;
  const vision = path.dirname(
    createRequire(path.join(ROOT, 'apps/web/package.json')).resolve('@mediapipe/tasks-vision'),
  );
  const files: Record<string, string> = {
    '/vision_bundle.mjs': path.join(vision, 'vision_bundle.mjs'),
    '/wasm/vision_wasm_internal.js': path.join(vision, 'wasm/vision_wasm_internal.js'),
    '/wasm/vision_wasm_internal.wasm': path.join(vision, 'wasm/vision_wasm_internal.wasm'),
    '/model.tflite': model,
  };
  const browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.route(`${ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    const file = files[pathname];
    if (!file)
      return route.fulfill({ status: 200, body: '<!doctype html>', contentType: 'text/html' });
    await route.fulfill({
      body: await readFile(file),
      contentType: TYPES[path.extname(file)] ?? 'application/octet-stream',
    });
  });
  await page.goto(`${ORIGIN}/index.html`);
  await page.evaluate(async (origin) => {
    const url = `${origin}/vision_bundle.mjs`;
    const { ImageEmbedder } = (await import(url)) as VisionModule;
    const made = await ImageEmbedder.createFromOptions(
      {
        wasmLoaderPath: `${origin}/wasm/vision_wasm_internal.js`,
        wasmBinaryPath: `${origin}/wasm/vision_wasm_internal.wasm`,
      },
      {
        baseOptions: { modelAssetPath: `${origin}/model.tflite`, delegate: 'CPU' },
        l2Normalize: true,
      },
    );
    Object.assign(globalThis, { embedder: made });
  }, ORIGIN);
  return {
    name,
    async embed({ width, height, rgb }) {
      const values = await page.evaluate(
        ({ width: w, height: h, rgb: text }) => {
          const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
          const data = new Uint8ClampedArray(w * h * 4);
          for (let i = 0; i < w * h; i++) {
            data.set(bytes.subarray(i * 3, i * 3 + 3), i * 4);
            data[i * 4 + 3] = 255;
          }
          const embedder = Reflect.get(globalThis, 'embedder') as PageGlobals['embedder'];
          const Image = Reflect.get(globalThis, 'ImageData') as PageGlobals['ImageData'];
          const [first] = embedder.embed(new Image(data, w, h)).embeddings;
          return Array.from(first?.floatEmbedding ?? []);
        },
        { width, height, rgb: rgb.toString('base64') },
      );
      if (values.length === 0) throw new Error(`${name} gives no embedding`);
      return Float32Array.from(values);
    },
    close: () => browser.close(),
  };
}

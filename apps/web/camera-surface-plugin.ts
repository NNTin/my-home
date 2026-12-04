import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { COMPONENT_END, packageRoot, stripCore } from './sakuga-plugin';
import { CLASSIFIER_LABELS } from './src/vision/classifier';
import { LABELS } from './src/vision/labels';

export const SURFACE_DIR = 'camera-surface';
export const SURFACE_PROTOCOL = 1;
export const MAX_SURFACE_BYTES = 4 * 1024 * 1024;
export const SURFACE_ELEMENTS = ['button', 'slider', 'toggle', 'shutter'] as const;
const SOURCES = ['index.html', 'surface.css', 'surface.js'] as const;

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export function surfaceSakuga(root = packageRoot()): string {
  const parts = SURFACE_ELEMENTS.map((name, index) => {
    const file = path.join(root, name, `${name}.js`);
    const source = readFileSync(file, 'utf8');
    if (index === 0) {
      if (!source.trimEnd().endsWith(COMPONENT_END)) throw new Error(`${file}: no component end`);
      return source;
    }
    return stripCore(source, file);
  });
  parts.push(readFileSync(path.join(root, 'icons/icons.js'), 'utf8'));
  return parts.join('\n');
}

export function surfaceNames(): string {
  const table = (rows: readonly (readonly [string, string])[]) =>
    rows.map(([name, category]) => [name, category]);
  const names = { words: table(LABELS), classifier: table(CLASSIFIER_LABELS) };
  return `globalThis.SurfaceNames = ${JSON.stringify(names)};\n`;
}

export interface SurfaceBundle {
  files: Map<string, Buffer>;
  manifest: {
    surfaceProtocol: number;
    bundle: string;
    entry: string;
    files: { name: string; size: number; sha256: string }[];
  };
}

export function surfaceBundle(
  sourceDir = fileURLToPath(new URL(`./${SURFACE_DIR}/`, import.meta.url)),
  sakugaRoot = packageRoot(),
): SurfaceBundle {
  const files = new Map<string, Buffer>();
  for (const name of SOURCES) files.set(name, readFileSync(path.join(sourceDir, name)));
  files.set('sakuga.js', Buffer.from(surfaceSakuga(sakugaRoot)));
  files.set('names.js', Buffer.from(surfaceNames()));
  const listed = [...files]
    .map(([name, data]) => ({ name, size: data.length, sha256: sha256(data) }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const total = listed.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_SURFACE_BYTES)
    throw new Error(`the camera surface is ${total} bytes, more than ${MAX_SURFACE_BYTES}`);
  const html = files.get('index.html')!.toString('utf8');
  for (const reference of html.matchAll(/(?:src|href)="([^"]+)"/g))
    if (!files.has(reference[1]!))
      throw new Error(`the camera surface names ${reference[1]}, which is not in its bundle`);
  if (/https?:\/\//.test(html)) throw new Error('the camera surface loads nothing from a network');
  const bundle = sha256(listed.map((f) => `${f.name} ${f.size} ${f.sha256}\n`).join(''));
  return {
    files,
    manifest: { surfaceProtocol: SURFACE_PROTOCOL, bundle, entry: 'index.html', files: listed },
  };
}

export function cameraSurface(): Plugin {
  return {
    name: 'my-home:camera-surface',
    apply: 'build',
    generateBundle() {
      const { files, manifest } = surfaceBundle();
      for (const [name, source] of files)
        this.emitFile({ type: 'asset', fileName: `${SURFACE_DIR}/${name}`, source });
      this.emitFile({
        type: 'asset',
        fileName: `${SURFACE_DIR}/manifest.json`,
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

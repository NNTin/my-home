// @vitest-environment node
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SurfaceManifest, SURFACE_METHODS, surfaceBundleText } from '@my-home/shared/android';
import { describe, expect, it } from 'vitest';
import {
  MAX_SURFACE_BYTES,
  MAX_SURFACE_SCRIPT_BYTES,
  SURFACE_FRAMES,
  SURFACE_PROTOCOL,
  surfaceBundle,
} from './camera-surface-plugin';

const source = fileURLToPath(new URL('./camera-surface/', import.meta.url));
const changed = (name: string, text: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'surface-'));
  cpSync(source, dir, { recursive: true });
  writeFileSync(path.join(dir, name), text);
  return dir;
};

describe('the camera surface bundle', () => {
  const { files, manifest } = surfaceBundle();

  it('has a manifest the shared shape accepts, naming every file with its size and hash', () => {
    expect(SurfaceManifest.parse(manifest)).toEqual(manifest);
    expect(manifest.surfaceProtocol).toBe(SURFACE_PROTOCOL);
    expect(manifest.files.map((file) => file.name)).toEqual([
      'frames.js',
      'index.html',
      'names.js',
      'sakuga.js',
      'surface.css',
      'surface.js',
    ]);
    for (const file of manifest.files) {
      const data = files.get(file.name)!;
      expect(file.size).toBe(data.length);
      expect(file.sha256).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });

  it('is identified by its files: the same bundle text as the app computes', () => {
    const text = surfaceBundleText(manifest.files);
    expect(manifest.bundle).toBe(createHash('sha256').update(text).digest('hex'));
    const other = surfaceBundle(changed('surface.css', 'body { margin: 0; }\n'));
    expect(other.manifest.bundle).not.toBe(manifest.bundle);
  });

  it('is small, loads nothing from a network and holds no home data', () => {
    const total = manifest.files.reduce((sum, file) => sum + file.size, 0);
    expect(total).toBeLessThan(MAX_SURFACE_BYTES / 4);
    for (const [name, data] of files) {
      const text = data.toString('utf8');
      expect(text, name).not.toMatch(/fetch\(|XMLHttpRequest|\/api\//);
    }
    expect(files.get('index.html')!.toString('utf8')).not.toMatch(/https?:\/\//);
  });

  const textOf = (name: string) => {
    const data = files.get(name);
    if (data === undefined) throw new Error(`the bundle has no ${name}`);
    return data.toString('utf8');
  };

  it('loads under 200 kB of script with its page, none of it an image', () => {
    const page = textOf('index.html');
    const scripts = [...page.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(scripts).toEqual(['sakuga.js', 'names.js', 'surface.js']);
    const loaded = scripts.reduce((sum, name) => sum + Buffer.byteLength(textOf(name)), 0);
    expect(MAX_SURFACE_SCRIPT_BYTES).toBe(200 * 1024);
    expect(loaded).toBeLessThan(MAX_SURFACE_SCRIPT_BYTES);
    for (const [name, data] of files)
      if (name !== SURFACE_FRAMES) expect(data.includes('data:image'), name).toBe(false);
    expect(page).not.toMatch(/<img|\.webp|\.png/);
  });

  it('keeps the toggle’s frames in a file of their own, which only the script asks for', () => {
    expect(textOf(SURFACE_FRAMES)).toMatch(
      /^globalThis\.SurfaceFrames = 'data:image\/webp;base64,[A-Za-z0-9+/=]+';\n$/,
    );
    expect(textOf('surface.js')).toContain(`frames.src = '${SURFACE_FRAMES}'`);
    const early = textOf('index.html').replace(
      '<script src="names.js">',
      `<script src="${SURFACE_FRAMES}"></script><script src="names.js">`,
    );
    expect(() => surfaceBundle(changed('index.html', early))).toThrow(/it comes after the page/);
  });

  it('refuses a page that names a file outside the bundle, or a network address', () => {
    const page = files.get('index.html')!.toString('utf8');
    expect(() =>
      surfaceBundle(changed('index.html', page.replace('surface.js', 'other.js'))),
    ).toThrow(/other\.js, which is not in its bundle/);
    expect(() =>
      surfaceBundle(
        changed('index.html', page.replace('sakuga.js', 'https://example.org/sakuga.js')),
      ),
    ).toThrow(/not in its bundle|nothing from a network/);
  });

  it('carries one copy of the Sakuga core, and the elements its page uses', () => {
    const sakuga = files.get('sakuga.js')!.toString('utf8');
    expect(sakuga.match(/\/\/ >>> sakuga core/g)).toHaveLength(1);
    const page = files.get('index.html')!.toString('utf8');
    for (const tag of new Set([...page.matchAll(/<(sakuga-[a-z-]+)/g)].map((m) => m[1]!)))
      expect(sakuga, tag).toContain(`'${tag}'`);
  });

  it('asks the camera only for the methods of the surface protocol', () => {
    const script = files.get('surface.js')!.toString('utf8');
    const called = new Set([...script.matchAll(/call\('([a-z.A-Z]+)'/g)].map((m) => m[1]!));
    expect([...called].sort()).toEqual([...SURFACE_METHODS].sort());
  });
});

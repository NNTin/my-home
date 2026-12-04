// @vitest-environment node
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SurfaceManifest, SURFACE_METHODS, surfaceBundleText } from '@my-home/shared/android';
import { describe, expect, it } from 'vitest';
import { MAX_SURFACE_BYTES, SURFACE_PROTOCOL, surfaceBundle } from './camera-surface-plugin';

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

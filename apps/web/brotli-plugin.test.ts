import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { brotli, precompressed } from './brotli-plugin';

let dir = '';
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const code = Array.from({ length: 400 }, (_, i) => `export const value${i} = ${i} * ${i};`).join(
  '\n',
);

function write(bundle: Record<string, object>, outDir: string | undefined) {
  const hook = precompressed().writeBundle;
  if (typeof hook !== 'function') throw new Error('the plugin has no writeBundle');
  Reflect.apply(hook, undefined, [{ dir: outDir }, bundle]);
}

describe('the precompressed build', () => {
  it('writes a .br beside each script and stylesheet of assets/, and beside nothing else', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'brotli-'));
    mkdirSync(path.join(dir, 'assets'));
    write(
      {
        a: { type: 'chunk', fileName: 'assets/main-1.js', code },
        b: { type: 'asset', fileName: 'assets/main-1.css', source: 'a{color:red}' },
        c: { type: 'asset', fileName: 'assets/frames-1.webp', source: new Uint8Array([1, 2, 3]) },
        d: { type: 'asset', fileName: 'index.html', source: '<html></html>' },
      },
      dir,
    );
    expect(readdirSync(dir, { recursive: true }).sort()).toEqual([
      'assets',
      'assets/main-1.css.br',
      'assets/main-1.js.br',
    ]);
    const file = readFileSync(path.join(dir, 'assets/main-1.js.br'));
    expect(brotliDecompressSync(file).toString()).toBe(code);
    expect(file.length).toBeLessThan(gzipSync(code, { level: 9 }).length);
  });

  it('refuses a build without an output directory', () => {
    expect(() => write({}, undefined)).toThrow(/no output directory/);
  });

  it('gives back the bytes it was given', () => {
    const bytes = new Uint8Array([0, 255, 7, 7, 7, 7]);
    expect([...brotliDecompressSync(brotli(bytes))]).toEqual([...bytes]);
  });
});

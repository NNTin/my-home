import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { brotli } from './brotli-plugin';

const tool = path.resolve(process.cwd(), '../../tools/check-bundle.mjs');
const main = { baseline: 'test', baselineGzipBytes: 1_000_000, maxGrowthGzipBytes: 0 };
const VENDOR = 'node_modules/.pnpm/three@0.1.0/node_modules/three/build/three.module.js';
let dir = '';

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const noise = (size: number) => {
  let text = '';
  while (text.length < size) text += Math.random().toString(36).slice(2);
  return `/*${text.slice(0, size)}*/`;
};

interface Built {
  preload?: boolean;
  vendorCode?: string;
  vendorModules?: Record<string, number>;
  initial?: object;
  precompressed?: boolean;
  br?: Record<string, string>;
  extra?: Record<string, string>;
  report?: boolean;
}

function build({
  preload = true,
  vendorCode = 'export const three=1;',
  vendorModules = { [VENDOR]: 900 },
  initial = {
    vendor: { maxGzipBytes: 2000, packagesOnly: true },
    index: { maxGzipBytes: 2000 },
  },
  precompressed = false,
  br,
  extra = {},
  report = true,
}: Built = {}) {
  dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));
  mkdirSync(path.join(dir, 'assets'));
  const files: Record<string, string> = {
    'assets/index-a.js': 'import{three}from"./vendor-b.js";export const app=three;',
    'assets/vendor-b.js': vendorCode,
    'assets/index-a.css': 'a{color:red}',
    ...extra,
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
  for (const [file, text] of Object.entries(br ?? (precompressed ? files : {})))
    writeFileSync(path.join(dir, `${file}.br`), brotli(text));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<html><head><title>t</title><script type="module" crossorigin src="/assets/index-a.js"></script>' +
      (preload ? '<link rel="modulepreload" crossorigin href="/assets/vendor-b.js">' : '') +
      Object.keys(extra)
        .map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`)
        .join('') +
      '<link rel="stylesheet" crossorigin href="/assets/index-a.css"></head></html>',
  );
  writeFileSync(
    path.join(dir, 'budget.json'),
    JSON.stringify({ main, initial, precompressed, lazy: {} }),
  );
  const reportFile = path.join(dir, 'report.json');
  if (report)
    writeFileSync(
      reportFile,
      JSON.stringify([
        { file: 'assets/index-a.js', entry: true, modules: { 'src/main.tsx': 100 } },
        { file: 'assets/vendor-b.js', entry: false, modules: vendorModules },
        ...Object.keys(extra).map((file) => ({
          file,
          entry: false,
          modules: { '\0rolldown/runtime.js': 10 },
        })),
      ]),
    );
  return spawnSync(
    process.execPath,
    [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json'), '--report', reportFile],
    { encoding: 'utf8' },
  );
}

describe('check-bundle: the initial chunks', () => {
  it('measures each against its own budget', () => {
    const result = build();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /vendor +\d+\.\d kB gzipped, an initial chunk \(assets\/vendor-b\.js\), budget 2\.0 kB/,
    );
    expect(result.stdout).toMatch(
      /index +\d+\.\d kB gzipped, an initial chunk \(assets\/index-a\.js\)/,
    );
  });

  it('fails when one is over its budget', () => {
    const result = build({ vendorCode: `export const three=1;${noise(9000)}` });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the initial chunk vendor is .* more than 2\.0 kB/);
  });

  it('fails when one has no budget: a new initial chunk is a decision', () => {
    const result = build({ initial: { index: { maxGzipBytes: 2000 } } });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the initial chunk assets\/vendor-b\.js has no budget/);
  });

  it('fails when a budget names a chunk that is not there', () => {
    const result = build({
      initial: {
        vendor: { maxGzipBytes: 2000 },
        index: { maxGzipBytes: 2000 },
        shared: { maxGzipBytes: 2000 },
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the initial chunk shared is missing/);
  });

  it('fails when the document does not ask for one: it would wait for its importer', () => {
    const result = build({ preload: false });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the initial chunk assets\/vendor-b\.js is not requested from index\.html/,
    );
  });
});

describe('check-bundle: the chunk of packages only', () => {
  it('fails when it imports another chunk: its name would change with it', () => {
    const result = build({
      vendorCode: 'import{app}from"./index-a.js";export const three=app;',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the initial chunk assets\/vendor-b\.js imports assets\/index-a\.js: its file name would change/,
    );
  });

  it('may import another chunk of packages only (the bundler puts its runtime in one)', () => {
    const result = build({
      vendorCode: 'import{t}from"./vendor-runtime-c.js";export const three=t;',
      initial: {
        vendor: { maxGzipBytes: 2000, packagesOnly: true },
        index: { maxGzipBytes: 2000 },
      },
      extra: { 'assets/vendor-runtime-c.js': 'export const t=1;' },
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it('fails when it holds a module of the app', () => {
    const result = build({ vendorModules: { [VENDOR]: 900, 'src/scene/Scene.tsx': 50 } });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the initial chunk vendor holds src\/scene\/Scene\.tsx, which is no package/,
    );
  });

  it('fails without the report: its modules cannot be checked', () => {
    const result = build({ report: false });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/holds packages only, and there is no bundle-report\.json/);
  });
});

describe('check-bundle: the precompressed files', () => {
  it('passes when every script and stylesheet has its .br, and prints the first load in brotli', () => {
    const result = build({ precompressed: true });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /first load +\d+\.\d kB as nginx sends it to a browser that accepts brotli/,
    );
    expect(result.stdout).not.toMatch(/\.br\b.*an initial chunk/);
  });

  it('fails when one is missing', () => {
    const result = build({
      precompressed: true,
      br: { 'assets/index-a.js': 'import{three}from"./vendor-b.js";export const app=three;' },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/assets\/vendor-b\.js has no \.br file beside it/);
    expect(result.stderr).toMatch(/assets\/index-a\.css has no \.br file beside it/);
  });

  it('fails when one holds other bytes than its file', () => {
    const result = build({
      precompressed: true,
      br: {
        'assets/index-a.js': 'export const app=2;',
        'assets/vendor-b.js': 'export const three=1;',
        'assets/index-a.css': 'a{color:red}',
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /assets\/index-a\.js\.br does not hold the bytes of assets\/index-a\.js/,
    );
  });
});

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const tool = path.resolve(process.cwd(), '../../tools/check-bundle.mjs');
const main = { baseline: 'test', baselineGzipBytes: 1_000_000, maxGrowthGzipBytes: 0 };
const THREE = 'node_modules/.pnpm/three@0.1.0/node_modules/three/build/three.module.js';
const REACT = 'node_modules/.pnpm/react@19.0.0/node_modules/react/index.js';
let dir = '';

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const noise = (size: number) => {
  let text = '';
  while (text.length < size) text += Math.random().toString(36).slice(2);
  return `/*${text.slice(0, size)}*/`;
};

const ROUTES = {
  '/': { modules: ['src/home-viewer/home-viewer.tsx'], maxGzipBytes: 3000, fromThePage: true },
  '/catalog': {
    modules: ['src/catalog-page/CatalogPage.tsx'],
    maxGzipBytes: 3000,
    without: ['viewer-vendor'],
  },
};

interface Built {
  routes?: object;
  early?: string[];
  catalogCode?: string;
  viewerVendorModules?: Record<string, number>;
  viewerVendorCode?: string;
}

function build({
  routes = ROUTES,
  early = ['/assets/home-viewer-c.js', '/assets/viewer-vendor-d.js'],
  catalogCode = 'import{react}from"./vendor-b.js";export const page=react;',
  viewerVendorModules = { [THREE]: 900 },
  viewerVendorCode = 'import{react}from"./vendor-b.js";export const three=react;',
}: Built = {}) {
  dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-routes-'));
  mkdirSync(path.join(dir, 'assets'));
  const files: Record<string, string> = {
    'assets/index-a.js': 'import{react}from"./vendor-b.js";export const app=react;',
    'assets/vendor-b.js': 'export const react=1;',
    'assets/home-viewer-c.js':
      'import{three}from"./viewer-vendor-d.js";import{app}from"./index-a.js";export const viewer=[three,app];',
    'assets/viewer-vendor-d.js': viewerVendorCode,
    'assets/CatalogPage-e.js': catalogCode,
    'assets/index-a.css': 'a{color:red}',
  };
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
  writeFileSync(
    path.join(dir, 'index.html'),
    `<html><head><script data-chunks='${JSON.stringify(early)}' data-styles='[]'>0</script>` +
      '<title>t</title><script type="module" crossorigin src="/assets/index-a.js"></script>' +
      '<link rel="modulepreload" crossorigin href="/assets/vendor-b.js">' +
      '<link rel="stylesheet" crossorigin href="/assets/index-a.css"></head></html>',
  );
  writeFileSync(
    path.join(dir, 'budget.json'),
    JSON.stringify({
      main,
      initial: {
        vendor: { maxGzipBytes: 2000, packagesOnly: true },
        index: { maxGzipBytes: 2000 },
      },
      packages: { 'viewer-vendor': { maxGzipBytes: 2000 } },
      routes,
      lazy: {},
    }),
  );
  const reportFile = path.join(dir, 'report.json');
  writeFileSync(
    reportFile,
    JSON.stringify([
      { file: 'assets/index-a.js', entry: true, modules: { 'src/main.tsx': 100 } },
      { file: 'assets/vendor-b.js', entry: false, modules: { [REACT]: 100 } },
      {
        file: 'assets/home-viewer-c.js',
        entry: false,
        modules: { 'src/home-viewer/home-viewer.tsx': 100 },
      },
      { file: 'assets/viewer-vendor-d.js', entry: false, modules: viewerVendorModules },
      {
        file: 'assets/CatalogPage-e.js',
        entry: false,
        modules: { 'src/catalog-page/CatalogPage.tsx': 100 },
      },
    ]),
  );
  return spawnSync(
    process.execPath,
    [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json'), '--report', reportFile],
    { encoding: 'utf8' },
  );
}

describe('check-bundle: what each route loads', () => {
  it('counts the entry, the route’s chunks and all they import, against the route’s budget', () => {
    const result = build();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/route \/ +\d+\.\d kB gzipped in 4 scripts .*budget 3\.0 kB/);
    expect(result.stdout).toMatch(/route \/catalog +\d+\.\d kB gzipped in 3 scripts/);
  });

  it('fails when a route is over its budget', () => {
    const result = build({
      catalogCode: `import{react}from"./vendor-b.js";export const page=react;${noise(9000)}`,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the route \/catalog loads .* of script, more than 3\.0 kB/);
    expect(result.stderr).not.toMatch(/the route \/ loads/);
  });

  it('fails when a route loads a chunk that is not for it: three.js on the catalogue', () => {
    const result = build({
      catalogCode: 'import{three}from"./viewer-vendor-d.js";export const page=three;',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the route \/catalog loads assets\/viewer-vendor-d\.js: viewer-vendor is not for this route/,
    );
  });

  it('fails when the document does not ask for a chunk of a route that says it does', () => {
    const result = build({ early: ['/assets/home-viewer-c.js'] });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the route \/ loads assets\/viewer-vendor-d\.js, which index\.html does not ask for/,
    );
    expect(result.stderr).not.toMatch(/the route \/catalog/);
  });

  it('fails when a route names a module that is in no chunk', () => {
    const result = build({
      routes: { '/gone': { modules: ['src/gone/Gone.tsx'], maxGzipBytes: 3000 } },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the route \/gone names src\/gone\/Gone\.tsx, which is in no chunk/,
    );
  });
});

describe('check-bundle: a chunk of packages that is not initial', () => {
  it('is measured, and may import the initial chunk of packages', () => {
    const result = build();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /viewer-vendor +\d+\.\d kB gzipped, a chunk of packages \(assets\/viewer-vendor-d\.js\)/,
    );
  });

  it('fails when it holds a module of the app: its name would change with the app', () => {
    const result = build({ viewerVendorModules: { [THREE]: 900, 'src/scene/Scene.tsx': 10 } });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the chunk of packages viewer-vendor holds src\/scene\/Scene\.tsx, which is no package/,
    );
  });

  it('fails when it imports a chunk of the app', () => {
    const result = build({
      viewerVendorCode: 'import{app}from"./index-a.js";export const three=app;',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the chunk of packages assets\/viewer-vendor-d\.js imports assets\/index-a\.js/,
    );
  });
});

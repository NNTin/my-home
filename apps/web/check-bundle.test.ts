import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const tool = path.resolve(process.cwd(), '../../tools/check-bundle.mjs');
const budget = {
  first: { 'sakuga-progress': { maxGzipBytes: 25_000, required: true } },
  main: { baseline: 'test', baselineGzipBytes: 1_000_000, maxGzipBytes: 0, maxGrowthGzipBytes: 0 },
  lazy: {},
};
let dir = '';

const noise = (size: number) => {
  let text = '';
  while (text.length < size) text += Math.random().toString(36).slice(2);
  return `/*${text.slice(0, size)}*/`;
};

function build(first: string | undefined, firstBytes = 1000) {
  dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));
  mkdirSync(path.join(dir, 'assets'));
  const tag = first ? `<script src="/assets/${first}"></script>` : '';
  writeFileSync(
    path.join(dir, 'index.html'),
    `<html><head>${tag}<title>t</title><script type="module" crossorigin src="/assets/index-a.js"></script>` +
      '<link rel="stylesheet" crossorigin href="/assets/index-a.css"></head></html>',
  );
  writeFileSync(path.join(dir, 'assets/index-a.js'), 'export{};');
  writeFileSync(path.join(dir, 'assets/index-a.css'), 'a{}');
  if (first) writeFileSync(path.join(dir, 'assets', first), noise(firstBytes));
  writeFileSync(path.join(dir, 'budget.json'), JSON.stringify(budget));
  return spawnSync(
    process.execPath,
    [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json')],
    { encoding: 'utf8' },
  );
}

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('check-bundle: the script that loads first', () => {
  it('is measured, and counted in the first load', () => {
    const result = build('sakuga-progress-1234abcd.js', 5000);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /sakuga-progress \d+\.\d kB gzipped, loaded first \(assets\/sakuga-progress-1234abcd\.js\), budget 25\.0 kB/,
    );
    expect(result.stdout).toMatch(/first load .*assets\/sakuga-progress-1234abcd\.js/);
    expect(result.stdout).not.toMatch(/loaded first \(assets\/index-a\.js\)/);
  });

  it('fails over its budget', () => {
    const result = build('sakuga-progress-1234abcd.js', 40_000);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the first script sakuga-progress is .* more than 25\.0 kB/);
  });

  it('fails when it is not loaded first', () => {
    const result = build(undefined);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the first script sakuga-progress is missing from index\.html/);
  });
});

function buildWithWebp({ inHtml = false, inlined = false, bytes = 3000 } = {}) {
  dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));
  mkdirSync(path.join(dir, 'assets'));
  const webp = Buffer.from(noise(bytes));
  const file = 'sakuga-toggle-rest-1234abcd.webp';
  writeFileSync(path.join(dir, 'assets', file), webp);
  writeFileSync(
    path.join(dir, 'index.html'),
    `<html><head>${inHtml ? `<link rel="preload" href="/assets/${file}">` : ''}<title>t</title>` +
      '<script type="module" crossorigin src="/assets/index-a.js"></script></head></html>',
  );
  const url = inlined ? `data:image/webp;base64,${webp.toString('base64')}` : `/assets/${file}`;
  writeFileSync(path.join(dir, 'assets/index-a.js'), `export const rest=${JSON.stringify(url)};`);
  const lazyBudget = {
    first: {},
    main: budget.main,
    lazy: { 'sakuga-toggle-rest': { maxGzipBytes: 12_000, required: true, ext: '.webp' } },
  };
  writeFileSync(path.join(dir, 'budget.json'), JSON.stringify(lazyBudget));
  return spawnSync(
    process.execPath,
    [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json')],
    { encoding: 'utf8' },
  );
}

describe("check-bundle: a lazy file with an ext (the toggle's WebP)", () => {
  it('is measured as sent, and the main chunk holds only its URL', () => {
    const result = buildWithWebp();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/sakuga-toggle-rest 3\.\d kB gzipped, budget 12\.0 kB/);
  });

  it('fails over its budget', () => {
    const result = buildWithWebp({ bytes: 20_000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the lazy chunk sakuga-toggle-rest is .* more than 12\.0 kB/);
  });

  it('fails when index.html names it: it would load first', () => {
    const result = buildWithWebp({ inHtml: true });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the lazy file assets\/sakuga-toggle-rest-1234abcd\.webp is named in index\.html/,
    );
  });

  it('fails when the main chunk holds its bytes (inlined as a data URL)', () => {
    const result = buildWithWebp({ inlined: true });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the main chunk holds the bytes of the lazy file/);
  });
});

describe('check-bundle: --help', () => {
  it('prints its usage and exits 0', () => {
    const result = spawnSync('node', [tool, '--help'], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Run after `pnpm build`: {2}node tools\/check-bundle\.mjs/m);
  });
});

function buildWithViewer(viewer: string | undefined, { beside = false, maxGzipBytes = 5000 } = {}) {
  dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));
  mkdirSync(path.join(dir, 'assets'));
  mkdirSync(path.join(dir, 'viewer'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<html><head><title>t</title><script type="module" crossorigin src="/assets/index-a.js"></script></head></html>',
  );
  writeFileSync(path.join(dir, 'assets/index-a.js'), 'export{};');
  if (viewer !== undefined) writeFileSync(path.join(dir, 'viewer/viewer.html'), viewer);
  if (beside) writeFileSync(path.join(dir, 'viewer/chunk-a.js'), 'export{};');
  writeFileSync(
    path.join(dir, 'budget.json'),
    JSON.stringify({
      main: { baseline: 'test', baselineGzipBytes: 1_000_000, maxGrowthGzipBytes: 0 },
      viewer: { file: 'viewer.html', maxGzipBytes },
    }),
  );
  return spawnSync(
    process.execPath,
    [
      tool,
      '--dist',
      dir,
      '--budget',
      path.join(dir, 'budget.json'),
      '--viewer',
      path.join(dir, 'viewer'),
    ],
    { encoding: 'utf8' },
  );
}

const viewerHtml = (code: string, head = '', css = 'a{color:var(--sk-ink)}') =>
  `<!doctype html><html><head><meta charset="UTF-8" />${head}<script>window.SakugaFX={}</script>` +
  `<title>v</title><style>${css}</style></head><body><div id="root"></div>` +
  `<script type="module">${code}</script></body></html>`;

const LIBRARIES =
  'class FileLoader{load(a){fetch(a).then(t=>t)}}class ImageBitmapLoader{load(e,o){' +
  'if(typeof fetch>`u`)warn(`ImageBitmapLoader: fetch() not supported.`);let s=fetch(e,o)}}' +
  'class Textures{fetch(e){return this.load(e)}arrive(e){return this.fetch(e)}}' +
  'const ns=`http://www.w3.org/2000/svg`,help=`https://react.dev/errors/418`;';

describe("check-bundle: the MCP App's viewer", () => {
  it('passes as one file that loads nothing, and prints its size', () => {
    const result = buildWithViewer(viewerHtml(LIBRARIES));
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(
      /viewer +\d+\.\d kB gzipped, \d+\.\d kB as text \(viewer\.html\), budget 5\.0 kB/,
    );
  });

  it('fails when it is missing, over its budget, or not alone', () => {
    const missing = buildWithViewer(undefined);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toMatch(/the viewer .*viewer\.html is missing/);

    const large = buildWithViewer(viewerHtml(LIBRARIES + noise(20_000)));
    expect(large.status).toBe(1);
    expect(large.stderr).toMatch(/the viewer is \d+\.\d kB, more than 5\.0 kB/);

    const split = buildWithViewer(viewerHtml(LIBRARIES), { beside: true });
    expect(split.status).toBe(1);
    expect(split.stderr).toMatch(/the viewer is not one file: chunk-a\.js beside viewer\.html/);
  });

  it.each([
    [
      'a script from a server',
      viewerHtml('', '<script src="/assets/a.js"></script>'),
      /elements that load/,
    ],
    [
      'a stylesheet link',
      viewerHtml('', '<link rel="stylesheet" href="/a.css">'),
      /elements that load/,
    ],
    [
      'an image',
      viewerHtml('').replace('<div id="root">', '<img alt=""><div id="root">'),
      /elements that load/,
    ],
    [
      'a font file',
      viewerHtml('', '', '@font-face{src:url(/font.woff2)}'),
      /a file that is not inlined/,
    ],
    ['an imported stylesheet', viewerHtml('', '', '@import "theme.css";'), /import a stylesheet/],
    [
      'a third fetch',
      viewerHtml(LIBRARIES + 'const scene=await fetch(`scene`);'),
      /calls fetch 3 times/,
    ],
    ['storage', viewerHtml('localStorage.setItem(`a`,`b`)'), /its code has localStorage/],
    ['a worker', viewerHtml('new Worker(`w.js`)'), /its code has new Worker/],
    ['a lazy chunk', viewerHtml('const m=await import(`./chunk.js`)'), /its code has import\(/],
    ['eval', viewerHtml('eval(`1`)'), /its code has eval\(/],
    ['a socket', viewerHtml('new WebSocket(`wss://a`)'), /its code has WebSocket/],
    [
      'an address of its own',
      viewerHtml('const at=`https://example.org/api/mcp`'),
      /names the address example\.org/,
    ],
  ])('fails on %s', (_what, html, message) => {
    const result = buildWithViewer(html, { maxGzipBytes: 50_000 });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(message);
  });

  it('takes an inlined image in the styles', () => {
    const result = buildWithViewer(
      viewerHtml(LIBRARIES, '', 'a{background:url(data:image/png;base64,AAAA)}'),
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });
});

describe('check-bundle: what the main chunk is made of', () => {
  it('sums its modules by package and folder, and names a package in two versions', () => {
    build(undefined);
    const report = path.join(dir, 'report.json');
    const store = 'node_modules/.pnpm';
    writeFileSync(
      report,
      JSON.stringify([
        {
          file: 'assets/index-a.js',
          entry: true,
          modules: {
            [`../../${store}/three@0.180.0/node_modules/three/build/three.module.js`]: 6000,
            [`../../${store}/zustand@4.5.7/node_modules/zustand/index.js`]: 300,
            [`../../${store}/zustand@5.1.0/node_modules/zustand/index.js`]: 200,
            'src/scene/Scene.tsx': 1500,
            'src/scene/Frame.tsx': 500,
            '../../packages/shared/src/model/home-model.ts': 1000,
          },
        },
        { file: 'assets/lazy-b.js', entry: false, modules: { 'src/views/render.ts': 9000 } },
      ]),
    );
    const result = spawnSync(
      process.execPath,
      [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json'), '--report', report],
      { encoding: 'utf8' },
    );
    expect(result.stdout).toMatch(/before the chunk is minified, and an estimate of its share/);
    expect(result.stdout).toMatch(/^ {2}three +6\.0 kB .* 63\.2%$/m);
    expect(result.stdout).toMatch(/^ {2}web\/scene +2\.0 kB /m);
    expect(result.stdout).toMatch(/^ {2}shared\/model +1\.0 kB /m);
    expect(result.stdout).not.toMatch(/views/);
    expect(result.stdout).toMatch(/packages in more than one version: zustand 4\.5\.7, 5\.1\.0/);
  });
});

describe("check-bundle: a lazy chunk's modules (the catalogue's piece builders)", () => {
  const PIECES = '^src/catalog/[^/]+/[^/]+/index\\.ts$';

  function buildWithPieces(mainModules: Record<string, number>, report = true) {
    dir = mkdtempSync(path.join(tmpdir(), 'check-bundle-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(
      path.join(dir, 'index.html'),
      '<html><head><script type="module" crossorigin src="/assets/index-a.js"></script></head></html>',
    );
    writeFileSync(path.join(dir, 'assets/index-a.js'), 'export{};');
    writeFileSync(path.join(dir, 'assets/catalog-pieces-1234abcd.js'), noise(2000));
    const lazy = { 'catalog-pieces': { maxGzipBytes: 5000, required: true, modules: PIECES } };
    writeFileSync(path.join(dir, 'budget.json'), JSON.stringify({ main: budget.main, lazy }));
    const file = path.join(dir, 'report.json');
    if (report)
      writeFileSync(
        file,
        JSON.stringify([
          { file: 'assets/index-a.js', entry: true, modules: mainModules },
          {
            file: 'assets/catalog-pieces-1234abcd.js',
            entry: false,
            modules: { 'src/catalog/furniture/sofa/index.ts': 900 },
          },
        ]),
      );
    return spawnSync(
      process.execPath,
      [tool, '--dist', dir, '--budget', path.join(dir, 'budget.json'), '--report', file],
      { encoding: 'utf8' },
    );
  }

  it('passes when the main chunk holds the shared helpers only', () => {
    const result = buildWithPieces({ 'src/catalog/parts.ts': 500, 'src/catalog/registry.ts': 300 });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/catalog-pieces \d+\.\d kB gzipped, budget 5\.0 kB/);
  });

  it('fails when the main chunk holds a piece module', () => {
    const result = buildWithPieces({
      'src/catalog/parts.ts': 500,
      'src/catalog/gate/swing/index.ts': 400,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(
      /the main chunk holds src\/catalog\/gate\/swing\/index\.ts, a module of the lazy chunk catalog-pieces/,
    );
  });

  it('fails without the report: the modules cannot be checked', () => {
    const result = buildWithPieces({}, false);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/there is no bundle-report\.json to check them/);
  });
});

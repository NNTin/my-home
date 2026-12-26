#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { initialChecks } from './check-bundle-initial.mjs';
import { routeChecks } from './check-bundle-routes.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const USAGE = `Checks the web build against apps/web/bundle-budget.json (docs/design/realistic-render.md §10.2):
- the main chunk (the entry and everything it imports statically) has not grown beyond its budget;
- each lazy chunk is within its budget and is not imported statically by the main chunk; a lazy entry's
  \`files\` are assets it fetches (the denoiser's weights), counted as they are: the server does not gzip them;
- a lazy entry with \`modules\` (a pattern of module paths under apps/web: the catalogue's piece builders,
  docs/design/hud.md §9.4) holds every module the pattern names: none of them is in the main chunk, by the
  build's bundle-report.json;
- a lazy entry with an \`ext\` other than \`.js\` is a file fetched lazily (the painted toggle's WebP frames,
  docs/design/hud.md §9.4), counted as sent; it must not be named in index.html (it is no part of the first load)
  and its bytes must not be in the main chunk (only its URL: not inlined as a data URL);
- each initial chunk (\`initial\`: the main chunk's files, by the start of their names) is within its own budget,
  has one, and is requested from the document (a module script or a modulepreload of index.html), so none waits
  for the chunk that imports it; one with \`packagesOnly\` holds only modules of node_modules (and the bundler's
  runtime) and imports only chunks of that kind, so its file name changes only with a package;
- each chunk of packages a page asks for later (\`packages\`: three.js and react-three-fiber for a 3D view) is
  within its budget and holds only modules of node_modules, by the same rule;
- each route (\`routes\`: an address and the modules of its page) loads no more than its budget: the main chunk
  and the chunks that hold those modules, with all they import statically. A route does not load a chunk it is
  to be \`without\`, and with \`fromThePage\` every script of it is named in index.html, so none waits for
  another (docs/loading.md § A page loads its own chunks);
- with \`precompressed\`, every script and stylesheet of assets/ has a .br file beside it that holds the same bytes
  (apps/web/brotli-plugin.ts; nginx answers with it), and the first load is printed in brotli too;
- each script that loads first (a classic <script src> in index.html, ahead of the main chunk: the loading
  bar, docs/loading.md) is within its budget. It also prints what the first load fetches in all: index.html,
  those scripts, the main chunk and its CSS.
- the MCP App's viewer (docs/design/mcp-app-viewer.md) is one self-contained HTML file within its budget that
  loads nothing: no element with an address, no storage, worker, eval or dynamic import, no network call but
  the two loaders three.js keeps and the view never constructs, and no address but XML namespaces and the
  links in the libraries' messages.
It also prints what the main chunk is made of, by package and folder, from the build's bundle-report.json,
and any package that is in it in more than one version.
Run after \`pnpm build\`:  node tools/check-bundle.mjs [--dist DIR] [--budget FILE] [--viewer DIR] [--report FILE]
Exit 0 within budget, 1 over budget or on an error.`;

const args = process.argv.slice(2);
if (args[0] === '--help') {
  console.log(USAGE);
  process.exit(0);
}
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? path.resolve(args[at + 1]) : path.join(root, fallback);
};
const dist = option('--dist', 'apps/web/dist');
const budgetFile = option('--budget', 'apps/web/bundle-budget.json');
const viewerDir = option('--viewer', 'apps/web/mcp-app/dist');
const reportFile = option('--report', 'apps/web/bundle-report.json');

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const gzipped = (file) => gzipSync(readFileSync(path.join(dist, file)), { level: 9 }).length;
const raw = (file) => readFileSync(path.join(dist, file)).length;

function staticImports(file) {
  const code = readFileSync(path.join(dist, file), 'utf8');
  const found = new Set();
  for (const match of code.matchAll(/(?:\bimport|\bfrom)\s*["']\.\/([\w.-]+\.js)["']/g))
    found.add(`assets/${match[1]}`);
  return found;
}

function mainChunks() {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  const entries = [...html.matchAll(/<script[^>]+type="module"[^>]+src="\/([^"]+\.js)"/g)].map(
    (m) => m[1],
  );
  if (entries.length === 0) throw new Error(`no module script in ${path.join(dist, 'index.html')}`);
  const reached = new Set(entries);
  for (const file of reached) for (const next of staticImports(file)) reached.add(next);
  return [...reached];
}

function firstScripts() {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  return [...html.matchAll(/<script\b([^>]*)>/g)]
    .map((m) => m[1])
    .filter((attrs) => !/type="module"/.test(attrs))
    .map((attrs) => attrs.match(/\bsrc="\/([^"]+\.js)"/)?.[1])
    .filter(Boolean);
}

function firstStyles() {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="\/([^"]+\.css)"/g)].map(
    (m) => m[1],
  );
}

const NEVER_IN_THE_VIEWER = [
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'sendBeacon',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'document.cookie',
  'new Worker',
  'SharedWorker',
  'importScripts',
  'serviceWorker',
  'createObjectURL',
  'import(',
  'eval(',
  'new Function',
];
const LIBRARY_FETCHES = 2;
const KNOWN_HOSTS = {
  'www.w3.org': 'XML namespaces',
  'react.dev': "React's error messages",
  'docs.pmnd.rs': "react-three-fiber's error messages",
  'github.com': "react-three-fiber's package description",
  'opencollective.com': "react-three-fiber's package description",
  'json-schema.org': "zod's JSON Schema names",
};

function viewerFindings(html) {
  const found = [];
  const scripts = [];
  const styles = [];
  const skeleton = html
    .replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (tag, code) => {
      scripts.push(code);
      return tag.slice(0, tag.indexOf('>') + 1) + '</script>';
    })
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/g, (_tag, css) => {
      styles.push(css);
      return '<style></style>';
    });
  const loading = skeleton.match(
    /\b(?:src|href|srcset|action|data)\s*=|<(?:link|img|iframe|object|embed|base)\b/gi,
  );
  if (loading) found.push(`its HTML has elements that load: ${[...new Set(loading)].join(', ')}`);
  for (const css of styles) {
    if (/@import\b/.test(css)) found.push('its styles import a stylesheet');
    if (/url\(\s*(?!["']?data:)/.test(css))
      found.push('its styles name a file that is not inlined');
  }
  const code = scripts.join('\n');
  for (const name of NEVER_IN_THE_VIEWER) {
    const at = code.indexOf(name);
    const before = at > 0 ? code[at - 1] : ' ';
    if (at >= 0 && !/[\w$]/.test(before)) found.push(`its code has ${name}`);
  }
  const fetches = code.match(/(?<![.\w$])fetch\((?!\)|[^()]*\)\s*\{)/g)?.length ?? 0;
  if (fetches > LIBRARY_FETCHES)
    found.push(
      `its code calls fetch ${fetches} times: three.js keeps ${LIBRARY_FETCHES} loaders, any more is the view's own`,
    );
  const hosts = new Set([...html.matchAll(/https?:\/\/([\w.-]+)/g)].map((m) => m[1]));
  for (const host of hosts)
    if (!Object.hasOwn(KNOWN_HOSTS, host)) found.push(`it names the address ${host}`);
  return found;
}

function checkViewer(budget, failures) {
  if (!budget) return;
  const file = path.join(viewerDir, budget.file);
  if (!existsSync(file)) {
    failures.push(`the viewer ${file} is missing: run pnpm build`);
    return;
  }
  const beside = readdirSync(viewerDir).filter((name) => name !== budget.file);
  if (beside.length > 0)
    failures.push(`the viewer is not one file: ${beside.join(', ')} beside ${budget.file}`);
  const html = readFileSync(file);
  const size = gzipSync(html, { level: 9 }).length;
  console.log(
    `viewer        ${kB(size)} gzipped, ${kB(html.length)} as text (${budget.file}), budget ${kB(budget.maxGzipBytes)}`,
  );
  if (size > budget.maxGzipBytes)
    failures.push(`the viewer is ${kB(size)}, more than ${kB(budget.maxGzipBytes)}`);
  for (const finding of viewerFindings(html.toString('utf8')))
    failures.push(`the viewer loads or stores: ${finding}`);
}

function groupOf(id) {
  const parts = id.split('/');
  const last = parts.lastIndexOf('node_modules');
  if (last >= 0) {
    const name = parts[last + 1]?.startsWith('@')
      ? `${parts[last + 1]}/${parts[last + 2]}`
      : parts[last + 1];
    const store = parts.indexOf('.pnpm');
    const pinned = store >= 0 ? parts[store + 1] : '';
    const version = pinned.match(/@(\d[^_]*)/)?.[1];
    return { group: name, version };
  }
  const at = parts.findIndex((part) => part === 'src');
  const owner = parts.includes('shared')
    ? 'shared'
    : parts.includes('sakuga-vfx')
      ? 'sakuga-vfx'
      : 'web';
  return {
    group: at >= 0 && parts[at + 1] && parts.length > at + 2 ? `${owner}/${parts[at + 1]}` : owner,
  };
}

function composition(report, files) {
  const groups = new Map();
  const versions = new Map();
  for (const chunk of report.filter((c) => files.includes(c.file)))
    for (const [id, length] of Object.entries(chunk.modules)) {
      const { group, version } = groupOf(id);
      groups.set(group, (groups.get(group) ?? 0) + length);
      if (version) versions.set(group, new Set([...(versions.get(group) ?? []), version]));
    }
  const total = [...groups.values()].reduce((a, b) => a + b, 0);
  const top = [...groups].sort((a, b) => b[1] - a[1]);
  const twice = [...versions]
    .filter(([, set]) => set.size > 1)
    .map(([g, set]) => `${g} ${[...set].join(', ')}`);
  return { total, top, twice };
}

function modulesInMain(name, pattern, files) {
  if (!pattern) return [];
  if (!existsSync(reportFile))
    return [
      `the lazy chunk ${name} names its modules, and there is no bundle-report.json to check them`,
    ];
  const wanted = new RegExp(pattern);
  return JSON.parse(readFileSync(reportFile, 'utf8'))
    .filter((chunk) => files.includes(chunk.file))
    .flatMap((chunk) => Object.keys(chunk.modules))
    .filter((id) => wanted.test(id))
    .map((id) => `the main chunk holds ${id}, a module of the lazy chunk ${name}`);
}

function printComposition(files, gzipSize) {
  if (!existsSync(reportFile))
    return console.log('main chunk    no bundle-report.json: no breakdown');
  const { total, top, twice } = composition(JSON.parse(readFileSync(reportFile, 'utf8')), files);
  console.log(
    'main chunk    is made of (each module before the chunk is minified, and an estimate of its share of the gzipped size in proportion to that):',
  );
  for (const [group, length] of top.slice(0, 20))
    console.log(
      `  ${group.padEnd(34)} ${kB(length).padStart(9)}  ≈${kB((gzipSize * length) / total).padStart(9)}  ${((100 * length) / total).toFixed(1)}%`,
    );
  console.log(
    `  … ${top.length - 20} more groups, ${kB(top.slice(20).reduce((a, [, l]) => a + l, 0))} before minification`,
  );
  console.log(
    `main chunk    packages in more than one version: ${twice.length ? twice.join('; ') : 'none'}`,
  );
}

function main() {
  if (!existsSync(dist)) throw new Error(`${dist} does not exist: run pnpm build first`);
  const budget = JSON.parse(readFileSync(budgetFile, 'utf8'));
  const failures = [];
  const chunks = mainChunks();
  const size = chunks.reduce((sum, file) => sum + gzipped(file), 0);
  const { baseline, baselineGzipBytes, maxGrowthGzipBytes } = budget.main;
  const growth = size - baselineGzipBytes;
  console.log(
    `main chunk    ${kB(size)} gzipped (${chunks.join(', ')}): ` +
      `${growth >= 0 ? '+' : ''}${kB(growth)} over ${baseline}, budget +${kB(maxGrowthGzipBytes)}`,
  );
  if (growth > maxGrowthGzipBytes)
    failures.push(`the main chunk grew by ${kB(growth)}, more than ${kB(maxGrowthGzipBytes)}`);
  printComposition(chunks, size);

  const assets = readdirSync(path.join(dist, 'assets'))
    .filter((name) => !name.endsWith('.br'))
    .map((name) => `assets/${name}`);
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  const initial = initialChecks({ dist, reportFile, budget, gzipped, raw, staticImports, kB });
  initial.chunks(chunks, html, failures);
  initial.packages(assets, failures);
  initial.precompressed(assets, failures);
  routeChecks({ dist, reportFile, budget, gzipped, raw, staticImports, kB }).routes(
    chunks,
    html,
    failures,
  );
  const mainCode = chunks.map((file) => readFileSync(path.join(dist, file), 'utf8'));
  for (const [name, lazy] of Object.entries(budget.lazy ?? {})) {
    const ext = lazy.ext ?? '.js';
    const files = assets.filter(
      (file) => path.basename(file).startsWith(`${name}-`) && file.endsWith(ext),
    );
    if (files.length === 0) {
      if (lazy.required)
        failures.push(`the lazy chunk ${name} is missing: is its code in the main chunk?`);
      else console.log(`${name.padEnd(13)} not built yet`);
      continue;
    }
    const codeSize = files.reduce(
      (sum, file) => sum + (ext === '.js' ? gzipped(file) : raw(file)),
      0,
    );
    if (ext !== '.js')
      for (const file of files) {
        if (html.includes(file))
          failures.push(`the lazy file ${file} is named in index.html: it would load first`);
        const head = readFileSync(path.join(dist, file)).subarray(0, 48).toString('base64');
        if (mainCode.some((code) => code.includes(head)))
          failures.push(
            `the main chunk holds the bytes of the lazy file ${file}, not only its URL`,
          );
      }
    const fetched = [];
    for (const prefix of lazy.files ?? []) {
      const found = assets.filter((file) => path.basename(file).startsWith(`${prefix}-`));
      if (found.length === 0)
        failures.push(`the file ${prefix} of the lazy chunk ${name} is missing`);
      fetched.push(...found);
    }
    const fetchedSize = fetched.reduce((sum, file) => sum + raw(file), 0);
    const lazySize = codeSize + fetchedSize;
    const limit = lazy.maxGzipBytes;
    console.log(
      `${name.padEnd(13)} ${kB(lazySize)} gzipped${
        fetched.length
          ? ` (code ${kB(codeSize)}, ${fetched.join(', ')} ${kB(fetchedSize)} as sent)`
          : ''
      }${limit === undefined ? '' : `, budget ${kB(limit)}`}`,
    );
    if (limit !== undefined && lazySize > limit)
      failures.push(`the lazy chunk ${name} is ${kB(lazySize)}, more than ${kB(limit)}`);
    for (const file of files)
      if (chunks.includes(file))
        failures.push(`the main chunk imports the lazy chunk ${file} statically`);
    failures.push(...modulesInMain(name, lazy.modules, chunks));
  }

  const first = firstScripts();
  for (const [name, script] of Object.entries(budget.first ?? {})) {
    const files = first.filter((file) => path.basename(file).startsWith(`${name}-`));
    if (files.length === 0) {
      if (script.required)
        failures.push(`the first script ${name} is missing from index.html: is it loaded first?`);
      else console.log(`${name.padEnd(13)} not loaded first`);
      continue;
    }
    const scriptSize = files.reduce((sum, file) => sum + gzipped(file), 0);
    console.log(
      `${name.padEnd(13)} ${kB(scriptSize)} gzipped, loaded first (${files.join(', ')}), budget ${kB(script.maxGzipBytes)}`,
    );
    if (scriptSize > script.maxGzipBytes)
      failures.push(
        `the first script ${name} is ${kB(scriptSize)}, more than ${kB(script.maxGzipBytes)}`,
      );
  }
  const parts = { 'index.html': gzipped('index.html') };
  for (const file of first) parts[file] = gzipped(file);
  for (const file of chunks) parts[file] = gzipped(file);
  for (const file of firstStyles()) parts[file] = gzipped(file);
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  console.log(
    `first load    ${kB(total)} gzipped: ` +
      Object.entries(parts)
        .map(([file, bytes]) => `${file} ${kB(bytes)}`)
        .join(', '),
  );
  initial.firstLoad(parts);

  checkViewer(budget.viewer, failures);

  for (const failure of failures) console.error(`FAILED: ${failure}`);
  if (failures.length === 0) console.log('bundle within budget');
  process.exit(failures.length ? 1 : 0);
}

try {
  main();
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  process.exit(1);
}

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const GOLDENS = ['furniture.json', 'outdoor.json', 'triangles.json'].map(
  (file) => `apps/web/src/catalog/__golden__/${file}`,
);
export const BASELINE = '.claude/skills/my-home-environments/scripts/visual-baseline.json';
const MODULE = /^apps\/web\/src\/catalog\/([a-z]+)\/([a-z0-9-]+)\//;
const PIECE = /"piece":"([a-z]+\.[a-z0-9-]+)"|^\s*"([a-z]+\.[a-z0-9-]+)":\s*\d/g;

export const piecesIn = (diff) => {
  const pieces = new Set();
  for (const line of diff.split('\n'))
    if (/^[-+](?![-+])/.test(line))
      for (const match of line.slice(1).matchAll(PIECE)) pieces.add(match[1] ?? match[2]);
  return pieces;
};

export const ownModules = (files) =>
  new Set(
    files
      .map((file) => file.match(MODULE))
      .filter(Boolean)
      .map(([, family, variant]) => `${family}.${variant}`),
  );

export const unnamed = ({ files, goldenDiff, body }) => {
  const own = ownModules(files);
  const text = body ?? '';
  return [...piecesIn(goldenDiff)]
    .filter((piece) => !own.has(piece))
    .filter(
      (piece) =>
        !new RegExp(String.raw`(?<![\w.-])${piece.replace('.', '\\.')}(?![\w-])`).test(text),
    )
    .sort();
};

const VIEW = /^[-+]\s*"([a-z0-9-]+)":\s*"[0-9a-f]{64}"/;

export const viewsIn = (diff) =>
  new Set(
    diff
      .split('\n')
      .map((line) => VIEW.exec(line)?.[1])
      .filter(Boolean),
  );

export const unnamedViews = ({ baselineDiff, body }) =>
  [...viewsIn(baselineDiff)].filter((view) => !(body ?? '').includes(`\`${view}\``)).sort();

export const VIEW_MESSAGE =
  "changed in the visual baseline (visual-diff.sh's known-good hashes): name it in backticks in the pull request's description and say why its picture changed";

export const MESSAGE =
  "changed in the goldens though its own module did not: a shared helper (catalog/cabinet.ts, parts.ts, …) changed it. Name each such type id in the pull request's description, and say whether the change is meant";

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });

export const main = (args, { error = console.error, log = console.log } = {}) => {
  const [mode, base, head, bodyFlag, bodyFile] = args;
  if (mode !== '--diff' || !base || !head || bodyFlag !== '--body' || !bodyFile) {
    error(
      'usage: check-named.mjs --diff <base> <head> --body <the pull request description, as a file>',
    );
    return 2;
  }
  const range = `${base}...${head}`;
  const files = git(['diff', '--name-only', range]).split('\n').filter(Boolean);
  const goldenDiff = git(['diff', '--no-color', '-U0', range, '--', ...GOLDENS]);
  const body = readFileSync(bodyFile, 'utf8');
  const missing = unnamed({ files, goldenDiff, body });
  for (const piece of missing) error(`${piece} ${MESSAGE}.`);
  const baselineDiff = git(['diff', '--no-color', '-U0', range, '--', BASELINE]);
  const views = unnamedViews({ baselineDiff, body });
  for (const view of views) error(`${view} ${VIEW_MESSAGE}.`);
  if (missing.length + views.length > 0) {
    error(
      '\nEdit the description, then re-run the check job: it reads the description as it is then.',
    );
    return 1;
  }
  log(
    'goldens: every type changed by another module, and every view changed in the visual baseline, is named in the pull request.',
  );
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NOT_COVERED = [/^docs\/design\//, /^packages\/sakuga-vfx\//, /^CLAUDE\.md$/];
const PATH = /^\.?[\w@-][\w.@-]*(?:\/[\w.@-]+)*\/?$/;
const SKILL = /^(\.claude\/skills\/[^/]+)\//;
const SKILL_LOCAL = /^(?:scripts|references|tests)\//;
const PNPM_BUILTIN = new Set([
  'add',
  'audit',
  'create',
  'dlx',
  'exec',
  'i',
  'install',
  'link',
  'list',
  'ls',
  'outdated',
  'pack',
  'prune',
  'publish',
  'rebuild',
  'remove',
  'run',
  'store',
  'up',
  'update',
  'why',
]);

const unfenced = (text) =>
  text.replace(/^ *```[\s\S]*?^ *```/gm, (block) => block.replace(/[^\n]/g, ''));

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

export const references = (doc, text, tops) => {
  const found = [];
  const body = unfenced(text);
  const skill = doc.match(SKILL)?.[1];
  for (const match of body.matchAll(/`([^`\n]+)`/g)) {
    const span = match[1].trim();
    const line = lineOf(body, match.index);
    if (span.startsWith('pnpm ')) {
      found.push({ kind: 'pnpm', line, span, words: span.split(/\s+/).slice(1) });
      continue;
    }
    if (!PATH.test(span)) continue;
    if (tops.has(span.split('/')[0]) && span.includes('/'))
      found.push({ kind: 'path', line, span, target: span.replace(/\/$/, '') });
    else if (skill && SKILL_LOCAL.test(span))
      found.push({
        kind: 'path',
        line,
        span,
        target: path.posix.join(skill, span.replace(/\/$/, '')),
      });
  }
  for (const match of body.matchAll(/\]\(([^)\s]+)\)/g)) {
    const link = match[1];
    if (/^(?:[a-z]+:|#)/i.test(link)) continue;
    const target = path.posix.normalize(
      path.posix.join(path.posix.dirname(doc), decodeURIComponent(link.split('#')[0])),
    );
    found.push({ kind: 'link', line: lineOf(body, match.index), span: link, target });
  }
  return found;
};

export const pnpmProblem = (words, scripts) => {
  let scope = '';
  const rest = [...words];
  if (rest[0] === '--filter') {
    scope = rest[1];
    rest.splice(0, 2);
  }
  const name = rest[0];
  if (!name || name.startsWith('-') || name.startsWith('<') || PNPM_BUILTIN.has(name))
    return undefined;
  if (!scripts.has(scope)) return `no workspace package is named ${scope}`;
  if (!scripts.get(scope).includes(name))
    return `${scope || 'the root package.json'} has no script "${name}"`;
  return undefined;
};

const git = (repo, args, input) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', input });

export const check = (repo) => {
  const files = git(repo, ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
  const tops = new Set(
    files.filter((file) => file.includes('/')).map((file) => file.split('/')[0]),
  );
  const scripts = new Map();
  for (const file of files.filter((file) => /(?:^|\/)package\.json$/.test(file))) {
    const json = JSON.parse(readFileSync(path.join(repo, file), 'utf8'));
    scripts.set(file === 'package.json' ? '' : json.name, Object.keys(json.scripts ?? {}));
  }
  const docs = files.filter(
    (file) => file.endsWith('.md') && !NOT_COVERED.some((pattern) => pattern.test(file)),
  );
  const missing = [];
  const problems = [];
  for (const doc of docs) {
    if (!existsSync(path.join(repo, doc))) continue;
    for (const found of references(doc, readFileSync(path.join(repo, doc), 'utf8'), tops)) {
      if (found.kind === 'pnpm') {
        const problem = pnpmProblem(found.words, scripts);
        if (problem) problems.push(`${doc}:${found.line}  \`${found.span}\`: ${problem}`);
      } else if (!existsSync(path.join(repo, found.target))) missing.push({ doc, ...found });
    }
  }
  const ignored = new Set(
    missing.length === 0
      ? []
      : git(
          repo,
          ['check-ignore', '--no-index', '--stdin'],
          missing.map((m) => m.target).join('\n'),
        )
          .stdout.split('\n')
          .filter(Boolean),
  );
  for (const found of missing)
    if (!ignored.has(found.target))
      problems.push(
        `${found.doc}:${found.line}  ${found.kind === 'link' ? 'link' : '`' + found.span + '`'}` +
          ` names ${found.target}, which does not exist: correct the path or drop what names it`,
      );
  return { docs: docs.length, problems };
};

export const main = ({ error = console.error, log = console.log } = {}) => {
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const { docs, problems } = check(repo);
  for (const problem of problems) error(problem);
  if (problems.length > 0) {
    error(`\n${problems.length} references to nothing in ${docs} docs.`);
    return 1;
  }
  log(`doc references: ${docs} docs, every path, link and pnpm script exists.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIZE_RULES } from '../size/index.mjs';
import { RATCHETED_RULES, TYPE_AWARE_RULES } from './index.mjs';

export const FILES = {
  'eslint-suppressions.json': [...RATCHETED_RULES, ...SIZE_RULES],
  'eslint-suppressions.types.json': TYPE_AWARE_RULES.filter((rule) => !/-promises$/.test(rule)),
};

const ESCAPE_ALTERNATIVES =
  'Fix the new report instead: a type guard, a zod parse at the boundary, the typed wrapper module of ' +
  'the library, a typed builder for a test fake (docs/escapes.md).';

const SIZE_ALTERNATIVES =
  'Fix the new report instead: move the state and actions to the owner module of their feature folder, ' +
  'a part of the file or function to a module of its own, a branch to a function named for it ' +
  '(docs/size.md).';

const alternatives = (rule) => (rule.startsWith('size/') ? SIZE_ALTERNATIVES : ESCAPE_ALTERNATIVES);

const totals = (suppressions) => {
  const sums = {};
  for (const rules of Object.values(suppressions))
    for (const [rule, { count }] of Object.entries(rules)) sums[rule] = (sums[rule] ?? 0) + count;
  return sums;
};

export const shape = (name, suppressions, exists, allowed = FILES[name] ?? RATCHETED_RULES) => {
  const found = [];
  for (const [file, rules] of Object.entries(suppressions)) {
    if (!exists(file))
      found.push(
        `${name}: ${file} no longer exists. Run the lint command with --prune-suppressions.`,
      );
    for (const rule of Object.keys(rules))
      if (!allowed.includes(rule))
        found.push(
          `${name}: ${file} suppresses ${rule}, which is not a ratcheted rule ` +
            `in ${name} (${allowed.join(', ')}). Fix what it reports and remove the entry.`,
        );
  }
  return found;
};

export const growth = (name, before, after, held = (_rule) => true) => {
  const found = [];
  const was = totals(before);
  const is = totals(after);
  for (const [rule, count] of Object.entries(is))
    if (held(rule) && count > (was[rule] ?? 0))
      found.push(
        `${name}: ${rule} grew from ${was[rule] ?? 0} to ${count}. The baseline only goes down. ` +
          alternatives(rule),
      );
  for (const [file, rules] of Object.entries(after))
    for (const [rule, { count }] of Object.entries(rules)) {
      if (!held(rule)) continue;
      const old = before[file]?.[rule]?.count;
      if (old !== undefined && count > old)
        found.push(
          `${name}: ${file} has ${count} of ${rule}, more than its ${old}. ${alternatives(rule)}`,
        );
      else if (old === undefined && (is[rule] ?? 0) > (was[rule] ?? 0))
        found.push(`${name}: ${file} is new with ${count} of ${rule}. ${alternatives(rule)}`);
    }
  return found;
};

const git = (repo, args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const RULES_MODULES = ['tools/eslint/escapes/index.mjs', 'tools/eslint/size/index.mjs'];

export const heldRules = (source) =>
  new Set(
    [...source.matchAll(/'((?:@typescript-eslint|escapes|size)\/[\w-]+)'/g)].map(
      (match) => match[1],
    ),
  );

const heldAt = (repo, commit) => {
  const held = new Set();
  for (const module of RULES_MODULES) {
    const listed = git(repo, ['ls-tree', '--name-only', commit, '--', module]).trim();
    if (listed !== '')
      for (const rule of heldRules(git(repo, ['show', `${commit}:${module}`]))) held.add(rule);
  }
  return held;
};

const at = (repo, commit, file) => {
  const listed = git(repo, ['ls-tree', '--name-only', commit, '--', file]).trim();
  return listed === '' ? null : JSON.parse(git(repo, ['show', `${commit}:${file}`]));
};

export const main = (
  argv = process.argv.slice(2),
  { error = console.error, cwd = process.cwd() } = {},
) => {
  const repo = git(cwd, ['rev-parse', '--show-toplevel']).trim();
  const found = [];
  const forked = argv[0] === '--diff' ? git(repo, ['merge-base', argv[1], argv[2]]).trim() : null;
  for (const name of Object.keys(FILES)) {
    const file = path.join(repo, name);
    if (!existsSync(file)) {
      found.push(`${name} is missing: the lint command reads it.`);
      continue;
    }
    const now = JSON.parse(readFileSync(file, 'utf8'));
    found.push(...shape(name, now, (entry) => existsSync(path.join(repo, entry))));
    const before = forked === null ? null : at(repo, forked, name);
    if (before !== null) {
      const held = heldAt(repo, forked);
      const head = at(repo, argv[2], name) ?? {};
      found.push(...growth(name, before, head, (rule) => held.has(rule)));
    }
  }
  for (const problem of found) error(problem);
  return found.length > 0 ? 1 : 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();

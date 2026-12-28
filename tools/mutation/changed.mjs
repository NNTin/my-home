import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FLOORS } from './ratchet.mjs';
import { mutateEntries, REPO } from './targets.mjs';

const globOf = (pattern) =>
  new RegExp(
    `^${pattern
      .split(/(\*\*\/|\*)/)
      .map((part) =>
        part === '**/'
          ? '(?:.*/)?'
          : part === '*'
            ? '[^/]*'
            : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'),
      )
      .join('')}$`,
  );

export function runsInFull(name, files, targets, before) {
  const target = targets[name];
  const was = before[name];
  if (!was) return true;
  const same = (key) => JSON.stringify(was[key]) === JSON.stringify(target[key]);
  if (!same('config') || !same('tests') || !same('floor')) return true;
  const configs = [
    `tools/mutation/${name}.stryker.mjs`,
    `${target.package}/mutation/${name}.vitest.mts`,
  ];
  if (configs.some((file) => files.includes(file))) return true;
  const patterns = [...mutateEntries(target).map(({ file }) => file), ...target.tests].map(globOf);
  return files.some(
    (file) =>
      file.startsWith(`${target.package}/`) &&
      patterns.some((pattern) => pattern.test(file.slice(target.package.length + 1))),
  );
}

export const plan = (files, targets, before) =>
  Object.entries(targets)
    .filter(([name]) => runsInFull(name, files, targets, before))
    .map(([target, { package: dir, postgres }]) => ({
      target,
      package: dir,
      postgres: Boolean(postgres),
    }));

export const snapshot = ({ TARGETS: targets, REPO: repo, strykerConfig: configOf }, { floors }) =>
  Object.fromEntries(
    Object.entries(targets).map(([name, target]) => [
      name,
      {
        ...target,
        floor: floors[name],
        config: JSON.stringify(configOf(name, {})).replaceAll(repo, ''),
      },
    ]),
  );

const git = (args) =>
  execFileSync('git', args, {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 << 20,
  });

const field = (value, key) =>
  typeof value === 'object' && value !== null ? value[key] : undefined;

const text = (value, key) => {
  const found = field(value, key);
  return typeof found === 'string' ? found : '';
};

const sha = (value) => text(value, 'sha');

export function pullRequestOf(event) {
  const pullRequest = field(event, 'pull_request');
  const stack = field(pullRequest, 'stack');
  return {
    base: sha(field(pullRequest, 'base')),
    baseRef: text(field(pullRequest, 'base'), 'ref'),
    defaultBranch: text(field(event, 'repository'), 'default_branch'),
    head: sha(field(pullRequest, 'head')),
    ...(stack
      ? {
          stack: {
            position: field(stack, 'position'),
            size: field(stack, 'size'),
            base: sha(field(stack, 'base')),
          },
        }
      : {}),
  };
}

export function baseOf(pullRequest) {
  const stack = pullRequest.stack;
  if (stack) return stack.position === stack.size ? stack.base : pullRequest.base;
  if (pullRequest.defaultBranch && pullRequest.baseRef !== pullRequest.defaultBranch)
    return `origin/${pullRequest.defaultBranch}`;
  return pullRequest.base;
}

export function rangeOf(event) {
  const pullRequest = pullRequestOf(event);
  return { base: baseOf(pullRequest), head: pullRequest.head };
}

export async function targetsAt(commit) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'mutation-targets-')));
  const copy = (file) => {
    const to = path.join(dir, file);
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, git(['show', `${commit}:${file}`]));
    return to;
  };
  try {
    const module = await import(pathToFileURL(copy('tools/mutation/targets.mjs')).href);
    for (const target of Object.values(module.TARGETS))
      for (const { file } of mutateEntries(target)) copy(`${target.package}/${file}`);
    return snapshot(module, JSON.parse(git(['show', `${commit}:${FLOORS}`])));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function main(argv = process.argv.slice(2), { out = console.log } = {}) {
  if (argv[0] !== '--plan') {
    out('Usage: changed.mjs --plan <base> <head> | --plan --event <path>');
    return 1;
  }
  const { base: from, head } =
    argv[1] === '--event'
      ? rangeOf(JSON.parse(readFileSync(argv[2], 'utf8')))
      : { base: argv[1], head: argv[2] };
  const base = git(['merge-base', from, head]).trim();
  const files = git(['diff', '--name-only', '--no-renames', base, head]).split('\n');
  out(JSON.stringify(plan(files, await targetsAt(head), await targetsAt(base))));
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();

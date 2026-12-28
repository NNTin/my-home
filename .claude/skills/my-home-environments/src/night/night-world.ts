import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { jsonOf } from '../client/json';
import { night, type NightDeps } from '../commands/night';
import { execute } from '../exit';
import { captureIo, fakeGh } from '../testing';
import type { Job, NightVerdict, Row } from './decide';

export const MAIN = 'a'.repeat(40);
export const DEPLOY = 'another deploy came first: staging ran bbb before the check, not aaa';

export const job = (
  name: string,
  conclusion: string | null = 'success',
  failed?: readonly string[],
): Job => ({
  name,
  conclusion,
  url: `https://github.example/job/${encodeURIComponent(name)}`,
  ...(failed && { failed }),
});
export const NIGHT = [
  job('staging / staging'),
  job('staging / perf 1/2'),
  job('staging / perf-timed'),
  job('staging / checks (live)'),
  job('staging / checks (catalog 1/2)'),
  job('properties'),
  job('mutation (web-save)'),
];
export const withJob = (name: string, conclusion: string | null, failed?: readonly string[]) =>
  NIGHT.map((one) => (one.name === name ? job(name, conclusion, failed) : one));
export const row = (lane: string, result: Row['result']): Row => ({
  lane,
  result,
  cause: result === 'pass' ? '' : 'a cause',
  url: null,
  issue: '',
});
export const before = (result: NightVerdict['result'], notCounted: boolean): NightVerdict => ({
  night: '2026-12-22T01:30:00.000Z',
  run: '41',
  branch: 'develop',
  result,
  reason: '',
  notCounted,
  rows: [],
});

export function world(given: {
  jobs?: Job[] | Error;
  issues?: unknown;
  live?: ({ commit: string; release: string } | null)[];
  head?: string | Error;
  env?: Record<string, string>;
  burnIn?: unknown[];
}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'night-test-'));
  const lives = [...(given.live ?? [])];
  const slept: number[] = [];
  const gh = fakeGh((args) => {
    if (args[0] === 'issue') return given.issues ?? [];
    if (args[1]?.includes('/commits/main')) return given.head ?? `${MAIN}\n`;
    if (given.jobs instanceof Error) return given.jobs;
    return {
      jobs: [...(given.jobs ?? NIGHT), job('night', null)].map((one, id) => ({
        id,
        name: one.name,
        conclusion: one.conclusion,
        html_url: one.url,
        ...(one.failed && {
          steps: [
            { name: 'Set up job', conclusion: 'success' },
            ...one.failed.map((name) => ({ name, conclusion: 'failure' })),
            { name: 'Complete job', conclusion: 'success' },
          ],
        }),
      })),
    };
  });
  const files = { output: path.join(dir, 'output'), summary: path.join(dir, 'summary') };
  const scripts = path.join(dir, 'scripts');
  if (given.burnIn) {
    mkdirSync(scripts);
    writeFileSync(path.join(scripts, 'night-findings.json'), JSON.stringify({ limitDays: 7 }));
    writeFileSync(
      path.join(scripts, 'night-burn-in.json'),
      JSON.stringify({ nights: 5, checks: given.burnIn }),
    );
  }
  const deps: NightDeps = {
    env: {
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '42',
      GITHUB_REF_NAME: 'develop',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      NIGHT_STAGING_TRIES: '3',
      ...given.env,
    },
    gh: gh.gh,
    live: async () => (lives.length > 1 ? lives.shift() : lives[0]) ?? null,
    sleep: async (ms) => {
      slept.push(ms);
    },
    now: () => new Date('2026-12-23T01:30:00Z'),
    ...(given.burnIn && { scripts }),
  };
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  return {
    dir,
    slept,
    gh,
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(
        night(() => deps),
        args,
        io,
      );
      return { code, io };
    },
    output: () => read(files.output),
    summary: () => read(files.summary),
    file: (name: string) => path.join(dir, name),
    json: (name: string) => jsonOf(z.unknown(), read(path.join(dir, name))),
    put: (name: string, value: unknown) => {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(
        path.join(dir, name),
        typeof value === 'string' ? value : JSON.stringify(value),
      );
    },
  };
}

export const summary = async (w: ReturnType<typeof world>, previous?: NightVerdict) => {
  if (previous) w.put('previous/night.json', previous);
  return w.run(
    'summary',
    '--lanes',
    w.file('lanes'),
    '--record',
    w.file('night.json'),
    ...(previous ? ['--previous', w.file('previous/night.json')] : []),
  );
};
export const notCounted = (w: ReturnType<typeof world>) =>
  w.put('lanes/night-lane-checks-1/night-lane.json', {
    lane: 'checks (catalog 1/2)',
    result: 'not-counted',
    cause: DEPLOY,
  });

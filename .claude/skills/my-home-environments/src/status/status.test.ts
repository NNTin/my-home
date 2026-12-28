import { readFileSync } from 'node:fs';
import { LiveStatusWrite, privateLeak, serviceStatus } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { connector } from '../commands/context';
import { statusPublisher } from '../commands/status-publisher';
import { execute } from '../exit';
import { BOT, captureIo, clientDeps, fakeFetch, fakeGh, siteToken } from '../testing';
import { backupStatus, type KubeJob } from './backups';
import { CI_JOBS, type CiJob, type CiRun, ciStatus, latestRuns, topLevelJob } from './ci';
import type { Tool } from '../client/tool';

const developYml = readFileSync(
  new URL('../../../../../.github/workflows/develop.yml', import.meta.url),
  'utf8',
);
const nodes = serviceStatus('ci')?.statusIds ?? [];
const boxes = serviceStatus('backups')?.statusIds ?? [];

const run = (databaseId: number, conclusion: string | null, status = 'completed'): CiRun => ({
  databaseId,
  status,
  conclusion,
  updatedAt: '2026-12-28T09:00:00Z',
});
const job = (name: string, conclusion: string | null, status = 'completed'): CiJob => ({
  name,
  status,
  conclusion,
});
const stateOf = (write: LiveStatusWrite, job: (typeof CI_JOBS)[number]) =>
  write.status[CI_JOBS.indexOf(job)]?.state;

describe('the CI board', () => {
  it('has a node for every top-level job of develop.yml, in the order of the workflow', () => {
    const jobs = developYml.slice(developYml.indexOf('\njobs:\n'));
    const ids = [...jobs.matchAll(/^ {2}([a-z0-9-]+):$/gm)].map((match) => match[1]);
    expect(ids).toEqual([...CI_JOBS]);
    expect(nodes).toHaveLength(CI_JOBS.length);
  });

  it('names the top-level job of a matrix or a reusable workflow job', () => {
    expect(topLevelJob('deploy (staging)')).toBe('deploy');
    expect(topLevelJob('environment-checks / staging-checks (mobile 2/3)')).toBe(
      'environment-checks',
    );
    expect(topLevelJob('check')).toBe('check');
  });

  it('turns a failed job red, a skipped one grey, and takes the worst part of a job', () => {
    const write = ciStatus(run(2, 'failure'), [
      job('check', 'failure'),
      job('test-postgres', 'success'),
      job('visual-baseline', 'skipped'),
      job('environment-checks / preview', 'success'),
      job('environment-checks / staging-checks (walk)', 'cancelled'),
      job('environment-checks / staging-checks (mobile 1/3)', 'skipped'),
    ]);
    expect(LiveStatusWrite.parse(write).service).toBe('ci');
    expect(write.status.map(({ statusId }) => statusId)).toEqual(nodes);
    expect(stateOf(write, 'test-postgres')).toBe('ok');
    expect(stateOf(write, 'check')).toBe('down');
    expect(stateOf(write, 'visual-baseline')).toBe('unknown');
    expect(stateOf(write, 'environment-checks')).toBe('degraded');
    expect(stateOf(write, 'promote')).toBe('unknown');
    expect(write.observedAt).toBe('2026-12-28T09:00:00Z');
  });

  it('shows a job still running with its state of the run before', () => {
    const write = ciStatus(
      run(3, null, 'in_progress'),
      [
        job('test-postgres', 'success'),
        job('check', null, 'in_progress'),
        job('publish', null, 'queued'),
      ],
      [job('check', 'failure'), job('visual-baseline', 'success')],
    );
    expect(stateOf(write, 'check')).toBe('down');
    expect(stateOf(write, 'publish')).toBe('unknown');
    expect(stateOf(write, 'visual-baseline')).toBe('ok');
    expect(stateOf(write, 'promote')).toBe('unknown');
  });

  it('reads the latest run that was not cancelled, and the completed one before it', () => {
    const runs = [
      run(5, 'cancelled'),
      run(4, '', 'in_progress'),
      run(3, 'cancelled'),
      run(2, 'success'),
    ];
    expect(latestRuns(runs)).toEqual({ latest: runs[1], previous: runs[3] });
    expect(latestRuns([])).toEqual({});
  });
});

const backupJob = (
  overrides: Partial<NonNullable<KubeJob['status']>>,
  owner = 'postgres-backup',
): KubeJob => ({
  metadata: { ownerReferences: [{ kind: 'CronJob', name: owner }] },
  status: { startTime: '2026-12-27T02:30:00Z', ...overrides },
});

describe('the backup shelf', () => {
  it('lights every box with the newest night, at the time it finished', () => {
    const write = backupStatus([
      backupJob({ succeeded: 1, completionTime: '2026-12-26T02:31:00Z' }),
      backupJob({
        conditions: [
          { type: 'Failed', status: 'True', lastTransitionTime: '2026-12-27T02:40:00Z' },
        ],
      }),
      backupJob({ succeeded: 1, completionTime: '2026-12-28T02:31:00Z' }, 'storage-check'),
      backupJob({}),
    ]);
    expect(write?.observedAt).toBe('2026-12-27T02:40:00.000Z');
    expect(write?.status.map(({ statusId }) => statusId)).toEqual(boxes);
    expect(write?.status.every(({ state }) => state === 'down')).toBe(true);
  });

  it('is ok after a night that succeeded, and writes nothing before any finished', () => {
    const ok = backupStatus([backupJob({ succeeded: 1, completionTime: '2026-12-28T02:31:00Z' })]);
    expect(ok?.status.every(({ state }) => state === 'ok')).toBe(true);
    expect(backupStatus([backupJob({})])).toBeUndefined();
    expect(backupStatus([])).toBeUndefined();
  });
});

describe('status-publisher.sh', () => {
  it('writes the CI states once, leaves out backups without kubectl, and sends nothing private', async () => {
    const puts: unknown[] = [];
    const fake = fakeFetch((url, init) => {
      if (url.startsWith('https://api.github.com/user')) return BOT;
      if (url.endsWith('/agent-auth/token')) return siteToken();
      if (url.endsWith('/api/homes/home-1/live/status') && init?.method === 'PUT') {
        const body = LiveStatusWrite.parse(JSON.parse(String(init.body)));
        puts.push(body);
        return {
          status: 200,
          body: {
            status: body.status.map((s) => ({ ...s, observedAt: '2026-12-28T09:00:00.000Z' })),
          },
        };
      }
      throw new Error(`unexpected request ${url}`);
    });
    const { gh } = fakeGh((args) =>
      args[0] === 'run'
        ? [run(7, 'failure')]
        : { jobs: [job('test-postgres', 'success'), job('check', 'failure')] },
    );
    const kubectl: Tool = async () => ({ missing: 'kubectl' });
    const io = captureIo();
    const code = await execute(
      statusPublisher({
        connect: connector(() => clientDeps(fake.fetch)),
        gh,
        tool: kubectl,
        sleep: async () => {},
        now: () => 'T',
      }),
      ['staging', '--once', '--home', 'home-1'],
      io,
    );
    expect(code, io.errors()).toBe(0);
    expect(puts).toHaveLength(1);
    const [put] = puts;
    expect(privateLeak(put)).toBeUndefined();
    expect(io.output()).toBe(`T ci: 1 down, 5 unknown, 1 ok, observed 2026-12-28T09:00:00Z\n`);
    expect(io.errors()).toContain('backups: skipped, kubectl is not installed here');
  });

  it('refuses production', async () => {
    const io = captureIo();
    const code = await execute(statusPublisher(), ['production', '--once'], io);
    expect(code).toBe(2);
  });
});

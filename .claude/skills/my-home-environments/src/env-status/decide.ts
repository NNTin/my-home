import { z } from 'zod';

export const Run = z.object({
  databaseId: z.number(),
  event: z.string(),
  headBranch: z.string(),
  headSha: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  createdAt: z.string(),
  url: z.string(),
});
export type Run = z.infer<typeof Run>;
export const RUN_FIELDS = Object.keys(Run.shape).join(',');

export const Job = z.object({
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  completedAt: z.string().nullable().optional(),
});
export type Job = z.infer<typeof Job>;
export const Jobs = z.object({ jobs: z.array(Job) });

export type PublishState = 'success' | 'skipped' | 'failed' | 'pending';

export interface Publish {
  readonly state: PublishState;
  readonly note: string;
  readonly failed: string;
  readonly completedAt: string | null;
}

export function publishOf(jobs: readonly Job[]): Publish {
  const publish = jobs.find((job) => job.name === 'publish');
  const deploy = jobs.find((job) => job.name === 'deploy');
  const failed = jobs
    .filter((job) => job.conclusion === 'failure' || job.conclusion === 'timed_out')
    .map((job) => job.name)
    .join(', ');
  const completed = publish?.status === 'completed';
  let state: PublishState;
  if (completed && publish?.conclusion === 'success') state = 'success';
  else if (!failed && completed && ['skipped', 'cancelled'].includes(publish?.conclusion ?? '')) {
    state = 'skipped';
  } else if (completed || failed) state = 'failed';
  else state = 'pending';
  const word = (job: Job | undefined) => job?.conclusion || job?.status || 'not started';
  return {
    state,
    note: `publish ${word(publish)}, deploy ${word(deploy)}`,
    failed,
    completedAt: publish?.completedAt ?? null,
  };
}

export type FreshState = 'OK' | 'PENDING' | 'CI_FAILED' | 'DEPLOYING' | 'BROKEN' | 'UNKNOWN';

export interface Fresh {
  readonly state: FreshState;
  readonly message: string;
}

export interface Freshness {
  readonly live: string;
  readonly expected: string;
  readonly label: string;
  readonly run: Run | null;
  readonly publish: Publish | null;
  readonly now: number;
  readonly staleMinutes: number;
}

export function minutesBetween(from: string, now: number): number {
  return Math.floor((now - Date.parse(from)) / 60_000);
}

export function classify(input: Freshness): Fresh {
  const { live, expected, label, run, publish, now, staleMinutes } = input;
  if (live === expected) return { state: 'OK', message: `runs ${label}` };
  if (!run || !publish) {
    return { state: 'PENDING', message: `no CI run for ${label} yet; runs ${live.slice(0, 7)}` };
  }
  const tail = `: ${run.url}`;
  switch (publish.state) {
    case 'pending':
      return {
        state: 'PENDING',
        message: `CI for ${label} is still running, image not published yet (${publish.note})${tail}`,
      };
    case 'failed':
    case 'skipped':
      return {
        state: 'CI_FAILED',
        message: `image for ${label} was not published (${publish.failed ? `failed: ${publish.failed}` : publish.note}); a CI issue${tail}`,
      };
    case 'success': {
      const age =
        publish.completedAt === null ? Infinity : minutesBetween(publish.completedAt, now);
      if (age < staleMinutes) {
        return {
          state: 'DEPLOYING',
          message: `image for ${label} published ${age} min ago (${publish.note}); BROKEN after ${staleMinutes} min${tail}`,
        };
      }
      return {
        state: 'BROKEN',
        message: `image for ${label} published ${age} min ago (> ${staleMinutes} min) but it still runs ${live.slice(0, 7)} (${publish.note})${tail}`,
      };
    }
  }
}

export function stagingCandidates(runs: readonly Run[]): Run[] {
  return runs
    .filter((run) => run.event === 'workflow_dispatch' || run.event === 'push')
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function describeRun(run: Run, pullRequest: number | null): string {
  switch (run.event) {
    case 'pull_request':
      return pullRequest === null
        ? `PR branch ${run.headBranch}`
        : `PR #${pullRequest} (${run.headBranch})`;
    case 'workflow_dispatch':
      return `dispatch of ${run.headBranch}`;
    default:
      return run.headBranch === 'main' ? 'main' : `tag ${run.headBranch}`;
  }
}

export function newerNote(described: string, publish: Publish): string | null {
  if (publish.state === 'pending') return `${described} is still publishing`;
  if (publish.state === 'failed') return `${described} publish failed (${publish.failed || '?'})`;
  return null;
}

export type EnvState = 'OK' | 'BROKEN' | Exclude<FreshState, 'UNKNOWN'>;

export function resultOf(probesPassed: boolean, fresh: Fresh | null): EnvState {
  if (!probesPassed) return 'BROKEN';
  if (!fresh || fresh.state === 'UNKNOWN') return 'OK';
  return fresh.state;
}

export function line(label: string, text: string): string {
  return `  ${label.padEnd(8)} ${text}`;
}

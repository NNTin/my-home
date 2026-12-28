import { type LiveStatusState, type LiveStatusWrite, serviceStatus } from '@my-home/shared/live';
import { z } from 'zod';
import { type StatusOf, worst } from './states';

export const CI_JOBS = [
  'changes',
  'check',
  'test-postgres',
  'mutation-plan',
  'mutation',
  'mutation-result',
  'docker',
  'chart',
  'publish',
  'deploy',
  'staging-after-merge',
  'environment-checks',
  'promote',
  'visual-baseline',
] as const;

export const CiRun = z.object({
  databaseId: z.number(),
  status: z.string(),
  conclusion: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});
export type CiRun = z.infer<typeof CiRun>;

export const CiJob = z.object({
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
});
export type CiJob = z.infer<typeof CiJob>;

const CONCLUSION: Readonly<Record<string, LiveStatusState>> = {
  success: 'ok',
  failure: 'down',
  timed_out: 'down',
  startup_failure: 'down',
  cancelled: 'degraded',
  action_required: 'degraded',
};

export const topLevelJob = (name: string): string => name.split(/ \(| \/ /)[0] ?? name;

export function latestRuns(runs: readonly CiRun[]): { latest?: CiRun; previous?: CiRun } {
  const counted = runs.filter(({ conclusion }) => conclusion !== 'cancelled');
  const latest = counted[0];
  const previous = counted.slice(1).find(({ status }) => status === 'completed');
  return { ...(latest && { latest }), ...(previous && { previous }) };
}

function jobStates(jobs: readonly CiJob[]): Map<string, LiveStatusState | 'running'> {
  const byJob = new Map<string, CiJob[]>();
  for (const job of jobs) {
    const id = topLevelJob(job.name);
    byJob.set(id, [...(byJob.get(id) ?? []), job]);
  }
  const states = new Map<string, LiveStatusState | 'running'>();
  for (const [id, parts] of byJob) {
    if (parts.some(({ status }) => status !== 'completed')) {
      states.set(id, 'running');
      continue;
    }
    const ran = parts.flatMap(({ conclusion }) => CONCLUSION[conclusion ?? ''] ?? []);
    states.set(id, ran.length > 0 ? worst(ran) : 'unknown');
  }
  return states;
}

export function ciStatus(
  latest: CiRun,
  jobs: readonly CiJob[],
  previousJobs: readonly CiJob[] = [],
): LiveStatusWrite {
  const nodes = serviceStatus('ci')?.statusIds ?? [];
  const now = jobStates(jobs);
  const before = jobStates(previousJobs);
  const status = CI_JOBS.map((job, n): StatusOf => {
    const state = now.get(job) ?? (latest.status === 'completed' ? 'unknown' : 'running');
    const shown = state === 'running' ? before.get(job) : state;
    return {
      statusId: nodes[n] ?? '',
      state: shown === undefined || shown === 'running' ? 'unknown' : shown,
    };
  });
  return { service: 'ci', observedAt: latest.updatedAt, status };
}

import { LiveStatusWrite, LiveStatusWritten } from '@my-home/shared/live';
import { z } from 'zod';
import type { Api } from '../client/api';
import { type GhRunner, ghJson, parseOutput } from '../client/gh';
import { capture, type Tool } from '../client/tool';
import { backupStatus, KubeJobList } from './backups';
import { CiJob, CiRun, ciStatus, latestRuns } from './ci';

export const REPO = 'NNTin/my-home';

const Jobs = z.object({ jobs: z.array(CiJob) });

export type Read = { readonly write: LiveStatusWrite } | { readonly skipped: string };

async function jobsOf(gh: GhRunner, run: CiRun): Promise<CiJob[]> {
  const answer = await ghJson(
    gh,
    ['api', `repos/${REPO}/actions/runs/${run.databaseId}/jobs?per_page=100`],
    Jobs,
  );
  if (!answer.ok) throw new Error(answer.message);
  return answer.value.jobs;
}

export async function readCi(gh: GhRunner): Promise<Read> {
  const runs = await ghJson(
    gh,
    [
      'run',
      'list',
      '--repo',
      REPO,
      '--workflow',
      'develop.yml',
      '--branch',
      'develop',
      '--event',
      'push',
      '--limit',
      '10',
      '--json',
      'databaseId,status,conclusion,updatedAt',
    ],
    z.array(CiRun),
  );
  if (!runs.ok) throw new Error(runs.message);
  const { latest, previous } = latestRuns(runs.value);
  if (!latest) return { skipped: 'develop has no run' };
  const jobs = await jobsOf(gh, latest);
  const before = previous ? await jobsOf(gh, previous) : [];
  return { write: ciStatus(latest, jobs, before) };
}

export async function readBackups(tool: Tool, namespace: string): Promise<Read> {
  const args = ['--namespace', namespace, 'get', 'jobs', '--output', 'json'];
  const answer = await capture(tool, 'kubectl', args);
  if ('missing' in answer) return { skipped: 'kubectl is not installed here' };
  if (answer.code !== 0) throw new Error(`kubectl get jobs: exit ${answer.code}`);
  const write = backupStatus(parseOutput('kubectl get jobs', answer.stdout, KubeJobList).items);
  return write ? { write } : { skipped: 'no finished backup job' };
}

export function summary(write: LiveStatusWrite): string {
  const counts = new Map<string, number>();
  for (const { state } of write.status) counts.set(state, (counts.get(state) ?? 0) + 1);
  const states = [...counts].map(([state, n]) => `${n} ${state}`).join(', ');
  return `${write.service}: ${states}, observed ${write.observedAt}`;
}

export async function publish(api: Api, homeId: string, write: LiveStatusWrite) {
  const body = LiveStatusWrite.parse(write);
  const answer = await api.json(
    LiveStatusWritten,
    'PUT',
    `/api/homes/${encodeURIComponent(homeId)}/live/status`,
    { json: body },
  );
  return answer.value;
}

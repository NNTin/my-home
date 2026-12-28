import { type LiveStatusWrite, serviceStatus } from '@my-home/shared/live';
import { z } from 'zod';

export const BACKUP_CRONJOB = 'postgres-backup';

const Condition = z.object({
  type: z.string(),
  status: z.string(),
  lastTransitionTime: z.iso.datetime({ offset: true }).optional(),
});

export const KubeJob = z.object({
  metadata: z.object({
    ownerReferences: z.array(z.object({ kind: z.string(), name: z.string() })).optional(),
  }),
  status: z
    .object({
      startTime: z.iso.datetime({ offset: true }).optional(),
      completionTime: z.iso.datetime({ offset: true }).optional(),
      succeeded: z.number().optional(),
      conditions: z.array(Condition).optional(),
    })
    .optional(),
});
export type KubeJob = z.infer<typeof KubeJob>;

export const KubeJobList = z.object({ items: z.array(KubeJob) });

const byCronJob = (job: KubeJob) =>
  (job.metadata.ownerReferences ?? []).some(
    ({ kind, name }) => kind === 'CronJob' && name === BACKUP_CRONJOB,
  );

const condition = (job: KubeJob, type: string) =>
  job.status?.conditions?.find((c) => c.type === type && c.status === 'True');

function resultOf(job: KubeJob): { ok: boolean; at: string } | undefined {
  const done = condition(job, 'Complete');
  if ((job.status?.succeeded ?? 0) > 0 || done) {
    const at = job.status?.completionTime ?? done?.lastTransitionTime;
    return at ? { ok: true, at } : undefined;
  }
  const failed = condition(job, 'Failed');
  return failed?.lastTransitionTime ? { ok: false, at: failed.lastTransitionTime } : undefined;
}

export function backupStatus(jobs: readonly KubeJob[]): LiveStatusWrite | undefined {
  const results = jobs
    .filter(byCronJob)
    .flatMap((job) => resultOf(job) ?? [])
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const night = results[0];
  if (!night) return undefined;
  const boxes = serviceStatus('backups')?.statusIds ?? [];
  return {
    service: 'backups',
    observedAt: new Date(night.at).toISOString(),
    status: boxes.map((statusId) => ({ statusId, state: night.ok ? 'ok' : 'down' })),
  };
}

import { describe, expect, it } from 'vitest';
import { serviceStatus } from '../model/service-status';
import { backupStatus, KubeJob, KubeJobList } from './backups';
import { LiveStatusObservation, LiveStatusWrite } from './index';

const boxes = serviceStatus('backups')?.statusIds ?? [];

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

describe('the Kubernetes Job list', () => {
  it('reads the fields of a Job list as the Kubernetes API answers it, and refuses another shape', () => {
    const list = KubeJobList.parse({
      kind: 'JobList',
      apiVersion: 'batch/v1',
      metadata: { resourceVersion: '1' },
      items: [
        {
          metadata: {
            name: 'postgres-backup-1',
            ownerReferences: [{ kind: 'CronJob', name: 'postgres-backup' }],
          },
          spec: {},
          status: { succeeded: 1, completionTime: '2026-12-28T02:31:00Z' },
        },
      ],
    });
    expect(backupStatus(list.items)?.observedAt).toBe('2026-12-28T02:31:00.000Z');
    expect(KubeJobList.safeParse({ kind: 'Status', code: 403 }).success).toBe(false);
    expect(KubeJob.safeParse({ status: {} }).success).toBe(false);
  });

  it('is an observation of the backups, which no publisher may write', () => {
    const write = backupStatus([
      backupJob({ succeeded: 1, completionTime: '2026-12-28T02:31:00Z' }),
    ]);
    expect(LiveStatusObservation.safeParse(write).success).toBe(true);
    expect(LiveStatusWrite.safeParse(write).success).toBe(false);
  });
});

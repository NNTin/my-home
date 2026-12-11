import { readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { HomeModel } from '@my-home/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { homesFolder } from '../paths';
import { atomically, lockSelected, type TxOf } from '../write';
import type { Db } from './types';
import { sameJson } from './history';
import { writeHomeProjection } from './homes';
import { layoutHeads } from './layout-schema';
import { homes } from './schema';
import { readHomeFile } from './seed';
import { isSeedFile } from './seed-sync';
import { useStore } from './uses';

export async function homeFiles(
  names: string[] | undefined,
  folder: string = homesFolder,
): Promise<string[]> {
  if (names) return names.map((name) => (isAbsolute(name) ? name : join(folder, name)));
  const found = (await readdir(folder))
    .filter((name) => name.endsWith('.json') && !isSeedFile(name))
    .sort();
  const ordered = [
    ...found.filter((name) => name === 'home.json'),
    ...found.filter((name) => name !== 'home.json'),
  ];
  return ordered.map((name) => join(folder, name));
}

export async function loadHomeFiles(files: string[]): Promise<HomeModel[]> {
  if (files.length === 0) throw new Error('No home files to sync');
  const models: HomeModel[] = [];
  for (const file of files) models.push(await readHomeFile(file));
  const seen = new Map<string, string>();
  models.forEach((model, i) => {
    const other = seen.get(model.id);
    if (other) throw new Error(`Home id "${model.id}" is in both ${other} and ${files[i]}`);
    seen.set(model.id, files[i]!);
  });
  return models;
}

export interface SyncResult {
  id: string;
  status: 'inserted' | 'replaced' | 'unchanged';
  needsAttention: string[];
}

export interface SyncReport {
  homes: SyncResult[];
  notInGit: string[];
}

export async function syncHomes(
  db: Db,
  input: { models: HomeModel[] } | { files: string[] },
  options: { retentionDays?: number } = {},
): Promise<SyncReport> {
  const models = 'models' in input ? input.models : await loadHomeFiles(input.files);
  const { statuses, managed } = await atomically(db, async (tx) => {
    const managed = await tx.select({ id: layoutHeads.homeId }).from(layoutHeads);
    const byId = new Map(models.map((model) => [model.id, model]));
    const ids = new Set([...byId.keys(), ...managed.map(({ id }) => id)]);
    const statuses = new Map<string, SyncResult['status']>();
    for (const id of ids) {
      const [stored] = await lockSelected(
        tx,
        homes,
        { name: homes.name, model: sql<unknown>`${homes.model}` },
        eq(homes.id, id),
      );
      const [head] = await tx.select().from(layoutHeads).where(eq(layoutHeads.homeId, id));
      const model = head ? head.model : byId.get(id);
      if (!model) continue;
      statuses.set(id, await materializeHome(tx, model, stored?.model, stored?.name));
    }
    return { statuses, managed };
  });

  const uses = useStore(db, { retentionDays: options.retentionDays ?? 30 });
  const report: SyncReport = { homes: [], notInGit: [] };
  for (const model of models) {
    const attention = await uses.list(model.id, { status: 'needs-attention' });
    report.homes.push({
      id: model.id,
      status: statuses.get(model.id) ?? 'unchanged',
      needsAttention: attention.map((u) => u.id),
    });
  }
  const synced = new Set([...models.map((m) => m.id), ...managed.map(({ id }) => id)]);
  const stored = await db.select({ id: homes.id }).from(homes).orderBy(asc(homes.id));
  report.notInGit = stored.map((h) => h.id).filter((id) => !synced.has(id));
  return report;
}

async function materializeHome(
  tx: TxOf<Db>,
  model: HomeModel,
  before: unknown,
  name: string | undefined,
): Promise<SyncResult['status']> {
  if (name === model.name && sameJson(before, model)) return 'unchanged';
  return writeHomeProjection(tx, model, name !== undefined);
}

export function describeSync(report: SyncReport): { info: string[]; warn: string[] } {
  const info = report.homes.map(({ id, status, needsAttention: n }) => {
    const count = `${n.length} ${n.length === 1 ? 'use needs' : 'uses need'} attention`;
    return `release: home "${id}" ${status}, ${count}${n.length > 0 ? `: ${n.join(', ')}` : ''}`;
  });
  const warn = report.notInGit.map(
    (id) => `release: home "${id}" is stored but not in the synced files; left alone`,
  );
  return { info, warn };
}

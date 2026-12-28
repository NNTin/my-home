import { readFile } from 'node:fs/promises';
import { describeIssues, formatIssues, HomeModel } from '@my-home/shared';
import { homeSpotIssues } from '@my-home/shared/activity-spots';
import { defaultHomeFile, defaultSeedFiles } from '../paths';
import type { Db } from './types';
import { homeStore } from './homes';
import { messageOf } from '../core/errors';

export async function readHomeFile(file: string): Promise<HomeModel> {
  let json: unknown;
  try {
    json = JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read home file ${file}: ${messageOf(err)}`, { cause: err });
  }
  const result = HomeModel.safeParse(json);
  if (!result.success) {
    throw new Error(`Invalid home file ${file}:\n${describeIssues(formatIssues(result.error))}`);
  }
  const spots = homeSpotIssues(result.data);
  if (spots.length > 0) {
    const lines = spots.map((issue) => `- spot ${issue.spotId}: ${issue.message}`).join('\n');
    throw new Error(`Invalid home file ${file}:\n${lines}`);
  }
  return result.data;
}

export interface SeedResult {
  id: string;
  status: 'inserted' | 'replaced' | 'unchanged';
}

export async function seed(
  db: Db,
  { file = defaultHomeFile, replace = false }: { file?: string; replace?: boolean } = {},
): Promise<SeedResult> {
  const model = await readHomeFile(file);
  const store = homeStore(db);
  if (replace) {
    const status = await store.upsert(model);
    return { id: model.id, status: status === 'created' ? 'inserted' : 'replaced' };
  }
  return { id: model.id, status: (await store.insert(model)) ? 'inserted' : 'unchanged' };
}

export async function seedHomes(
  db: Db,
  { files = defaultSeedFiles, replace = false }: { files?: string[]; replace?: boolean } = {},
): Promise<SeedResult[]> {
  const results: SeedResult[] = [];
  for (const file of files) results.push(await seed(db, { file, replace }));
  return results;
}

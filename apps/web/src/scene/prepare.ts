import type { HomeModel, ListPlacementsResponse } from '@my-home/shared';
import { buildHome } from '../builder/buildHome';
import { shellItems } from '../builder/drawList';
import { furniture } from '../catalog/furniture';
import { measured } from '../loading/sceneSteps';
import { keepFirstLoad, type KnownOverrides } from '../placements/firstLoad';
import { batchOf, itemsByKey, type Batch } from './batches';
import { pieceDraw } from './FurnitureLayer';
import { looseView } from './furnitureViews';
import { keepPrepared, type Prepared } from './prepared';

export const TURN_MS = 12;

interface Yielding {
  scheduler?: { yield?: () => Promise<void> };
}

export function nextTurn(): Promise<void> {
  const given = (globalThis as Yielding).scheduler?.yield?.();
  if (given) return given;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}

export interface PrepareOptions {
  planColours: boolean;
  ended: () => boolean;
  pause?: () => Promise<void>;
  now?: () => number;
}

export async function prepareScene(
  model: HomeModel,
  overrides: KnownOverrides | undefined,
  placements: ListPlacementsResponse | undefined,
  { planColours, ended, pause = nextTurn, now = () => performance.now() }: PrepareOptions,
): Promise<void> {
  keepPrepared(undefined);
  keepFirstLoad({
    homeId: model.id,
    ...(overrides && { overrides }),
    ...(placements && { placements: Promise.resolve(placements) }),
  });
  let since = now();
  const breathe = async () => {
    if (now() - since < TURN_MS) return true;
    await pause();
    since = now();
    return !ended();
  };
  if (!overrides) return;
  await pause();
  if (ended()) return;
  const scene = measured('house', () => buildHome(model, overrides.map));
  const prepared: Prepared = { model, overrides: overrides.map, scene };
  keepPrepared(prepared);
  for (const placement of placements?.items ?? []) {
    if (placement.trash !== null) continue;
    if (!(await breathe())) return;
    measured('furniture', () => {
      const type = furniture.resolve(placement.typeId, placement.params);
      if (type) pieceDraw(type.parts, looseView(type) !== undefined, type.shadow);
    });
  }
  const shell: Batch[] = [];
  for (const [key, items] of itemsByKey(shellItems(scene, { planColours }))) {
    if (!(await breathe())) return;
    shell.push(measured('shell', () => batchOf(key, items)));
  }
  prepared.shell = { planColours, batches: shell };
  await pause();
}

import { useMemo } from 'react';
import type { HomeModel } from '@my-home/shared';
import { groundAt, type HomeScene } from '../builder/buildHome';
import { UNKNOWN_SIZE } from '../catalog/furniture';
import { elevationOfItem, mountingOfItem, type EditorItem } from '../editor/item';
import { typeOf, worldFootprints, type EditorContext } from '../editor/operations';
import { measured } from '../loading/sceneSteps';
import type { DragProfile } from './dragProfile';
import { buildWalkWorld, type FurnitureBlocker, type WalkWorld } from './world';

export function furnitureBlockers(
  scene: HomeScene,
  ctx: EditorContext,
  items: EditorItem[],
): FurnitureBlocker[] {
  return items.flatMap((item): FurnitureBlocker[] => {
    const type = typeOf(ctx, item);
    const level = ctx.plans.get(item.levelId);
    if (!level || mountingOfItem(item) !== 'floor' || type?.open) return [];
    const ground = type?.outdoor
      ? groundAt(scene.terrain, [item.position.x, item.position.z], level.elevation) -
        level.elevation
      : 0;
    return worldFootprints(ctx, item).map((polygon) => ({
      levelId: item.levelId,
      polygon,
      height: type?.standing ?? UNKNOWN_SIZE.height,
      bottom: ground + elevationOfItem(item),
    }));
  });
}

export function useWalkWorld(
  model: HomeModel,
  scene: HomeScene,
  ctx: EditorContext,
  items: EditorItem[],
  profile: DragProfile,
): WalkWorld {
  return useMemo(() => {
    profile.count('rebuilds');
    return measured('walk', () => {
      const blockers = profile.time('dynamic', () => furnitureBlockers(scene, ctx, items));
      return profile.time('static', () => buildWalkWorld(model, scene, blockers));
    });
  }, [model, scene, ctx, items, profile]);
}

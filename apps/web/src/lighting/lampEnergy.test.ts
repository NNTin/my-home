import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { defaultVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import type { Vec2, Vec3 } from '../geom/types';
import { furnitureViews } from '../scene/furnitureViews';
import { EYE_HEIGHT } from '../walk/world';
import { lampRooms, litEmitters, POOL_SIZE, roomAt, sceneEmitters, type Emitter } from './lamps';

interface Route {
  name: string;
  levelId: string;
  y: number;
  from: Vec2;
  to: Vec2;
  threshold: Vec2;
}

const BRIGHTNESS = pathToFileURL(
  join(process.cwd(), '../../.claude/skills/my-home-environments/scripts/brightness.mjs'),
).href;
const { doorRoutes } = (await import(/* @vite-ignore */ BRIGHTNESS)) as {
  doorRoutes(model: unknown): Route[];
};

const STEP = 0.1;
const WHOLE = 0.99;

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));
const scene = buildHome(model);
const ctx = createContext(model, furniture, defaultSettings);
const items = seed.placements.map((p) => ({
  id: p.id,
  typeId: p.typeId,
  name: p.name,
  levelId: p.levelId,
  position: p.position,
  rotationY: p.rotationY,
  ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
  ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
  params: { ...p.params },
}));
const rooms = lampRooms(scene);
const emitters = sceneEmitters(furnitureViews(ctx, items, scene, defaultVisibility(scene)), rooms);
const routes = doorRoutes(structuredClone(homeJson));
const nameOf = (id: string) => model.rooms.find((r) => r.id === id)?.name ?? id;

const energy = (lamps: readonly Emitter[], roomId: string) =>
  lamps.filter((e) => e.roomId === roomId).reduce((sum, e) => sum + e.intensity, 0);

function litShares(eye: Vec3, slots: number, roomIds: readonly string[]): number[] {
  const lit = litEmitters(emitters, eye, slots);
  return roomIds.map((id) => {
    const on = lit
      .filter(({ emitter }) => emitter.roomId === id)
      .reduce((sum, { emitter, share }) => sum + emitter.intensity * share, 0);
    return on / energy(emitters, id);
  });
}

function stopsOf(route: Route): { past: number; eye: Vec3 }[] {
  const [dx, dz] = [route.to[0] - route.from[0], route.to[1] - route.from[1]];
  const length = Math.hypot(dx, dz);
  const before =
    ((route.threshold[0] - route.from[0]) * dx + (route.threshold[1] - route.from[1]) * dz) /
    length;
  const count = Math.floor(length / STEP);
  return Array.from({ length: count + 1 }, (_, i) => ({
    past: i * STEP - before,
    eye: [
      route.from[0] + (dx / length) * i * STEP,
      route.y + EYE_HEIGHT,
      route.from[1] + (dz / length) * i * STEP,
    ],
  }));
}

function roomsSeen(route: Route): string[] {
  const ends = [route.from, route.to].flatMap(([x, z]) => {
    const room = roomAt(rooms, [x, route.y + EYE_HEIGHT, z]);
    return room ? [room.id, ...(room.open ?? [])] : [];
  });
  return [...new Set(ends)].filter((id) => energy(emitters, id) > 0);
}

describe('the lamp energy of each room along the light routes', () => {
  it('finds both routes of the light check, and lamps in every room on them', () => {
    expect(routes).toHaveLength(2);
    for (const route of routes) expect(roomsSeen(route).length).toBeGreaterThan(0);
  });

  it.fails(
    'lights the whole lamp energy of every room on a route, at every stop, on a phone and a desktop',
    () => {
      const short: string[] = [];
      for (const route of routes) {
        const seen = roomsSeen(route);
        for (const [device, slots] of Object.entries(POOL_SIZE)) {
          const lines = [
            `${route.name}, ${device} (${slots} lights): the share of each room's lamp energy lit`,
          ];
          lines.push(`  past door  ${seen.map((id) => nameOf(id).padStart(12)).join(' ')}`);
          for (const { past, eye } of stopsOf(route)) {
            const shares = litShares(eye, slots, seen);
            lines.push(
              `  ${past.toFixed(2).padStart(7)} m  ${shares.map((s) => s.toFixed(2).padStart(12)).join(' ')}`,
            );
            shares.forEach((share, i) => {
              if (share < WHOLE)
                short.push(
                  `${route.name}, ${device}, ${past.toFixed(2)} m: ${nameOf(seen[i] ?? '')} ${share.toFixed(2)}`,
                );
            });
          }
          console.log(lines.join('\n'));
        }
      }
      console.log(`${short.length} stops and rooms short of the whole lamp energy`);
      expect(short).toEqual([]);
    },
  );
});

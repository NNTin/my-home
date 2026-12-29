import { HomeModel, HomeSeed } from '@my-home/shared';
import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { defaultVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import type { Vec2, Vec3 } from '../geom/types';
import {
  ROOM_BOUNDS_FADE,
  ROOM_BOUNDS_MARGIN,
  roomBoundsChunk,
  roomBoundsUniforms,
  type RoomBounds,
} from '../graphics/roomBounds';
import { furnitureViews } from '../scene/furnitureViews';
import { contactChunks } from './contactShadow';
import { insideLampOutline, lampRooms, sceneEmitters, type Emitter } from './lamps';
import { rigFor } from './rig';
import { boundsOf, openLength, openNeighbours, roomBounds, type LevelWall } from './roomOpenings';
import { deviceLights, SceneLights } from './sceneLights';

const square = (id: string, x0: number, x1: number, levelId = 'level') => ({
  id,
  levelId,
  outline: [
    [x0, 0],
    [x1, 0],
    [x1, 4],
    [x0, 4],
  ] as Vec2[],
  floor: 0,
  ceiling: 2.5,
});
const wall = (z0: number, z1: number, levelId = 'level'): LevelWall => ({
  levelId,
  center: [4, 1.25, (z0 + z1) / 2],
  size: [z1 - z0, 2.5, 0.24],
  rotationY: Math.PI / 2,
});
const a = square('a', 0, 4);
const b = square('b', 4, 8);

const beyond = (box: RoomBounds, [x, y, z]: Vec3) =>
  Math.max(
    box.low[0] - x,
    x - box.high[0],
    box.low[1] - y,
    y - box.high[1],
    box.low[2] - z,
    z - box.high[2],
    0,
  );
const share = (boxes: readonly RoomBounds[], at: Vec3) =>
  Math.max(
    ...boxes.map((box) =>
      beyond(box, at) >= ROOM_BOUNDS_FADE ? 0 : beyond(box, at) > 0 ? 0.5 : 1,
    ),
  );

describe('rooms open to each other', () => {
  it('are rooms of a level that share an edge no wall stands on', () => {
    expect(openLength(a, b, [])).toBeCloseTo(4);
    expect(openLength(a, b, [wall(0, 4)])).toBe(0);
    expect(openLength(a, b, [wall(0, 1.5), wall(1.5, 2.3), wall(2.3, 4)])).toBe(0);
    expect(openLength(a, b, [wall(0, 2)])).toBeCloseTo(2);
    expect(openLength(a, square('c', 4, 8, 'other'), [])).toBe(0);
    expect(openLength(a, square('d', 5, 8), [])).toBe(0);
  });

  it('count from a stretch of 30 cm, so a gap at a corner does not open a room', () => {
    expect(openNeighbours([a, b], [wall(0, 3.8)]).size).toBe(0);
    expect(openNeighbours([a, b], [wall(0, 3)])).toEqual(
      new Map([
        ['a', ['b']],
        ['b', ['a']],
      ]),
    );
  });

  it('light each other: a lamp has its room’s box, grown by the margin, and one box of the rooms it is open to', () => {
    const m = ROOM_BOUNDS_MARGIN;
    expect(boundsOf([a])).toEqual({ low: [-m, -m, -m], high: [4 + m, 2.5 + m, 4 + m] });
    expect(roomBounds(a, [a, b])).toEqual([boundsOf([a])]);
    expect(roomBounds({ ...a, open: ['b'] }, [a, b])).toEqual([boundsOf([a]), boundsOf([b])]);
  });
});

describe('the room bounds of the lamps of "Our home"', () => {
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
  const emitters = sceneEmitters(
    furnitureViews(ctx, items, scene, defaultVisibility(scene)),
    rooms,
  );
  const floorPoints = (room: (typeof rooms)[number], inset: number): Vec3[] => {
    const xs = room.outline.map(([x]) => x);
    const zs = room.outline.map(([, z]) => z);
    const points: Vec3[] = [];
    for (let x = Math.min(...xs) + inset; x <= Math.max(...xs) - inset; x += 0.1)
      for (let z = Math.min(...zs) + inset; z <= Math.max(...zs) - inset; z += 0.1)
        if (insideLampOutline(room.outline, x, z)) points.push([x, room.floor, z]);
    return points;
  };

  it('opens only the kitchen to the corridor: every other room has a wall or a door to the next', () => {
    expect(Object.fromEntries(rooms.filter((r) => r.open).map((r) => [r.id, r.open]))).toEqual({
      'souterrain-kitchen': ['souterrain-corridor'],
      'souterrain-corridor': ['souterrain-kitchen'],
    });
  });

  it('light all of a lamp’s own floor and of the rooms open to it, and no floor behind a wall', () => {
    const lamps = emitters.filter(
      (e): e is Emitter & { bounds: RoomBounds[] } => e.bounds !== undefined,
    );
    expect(lamps.length).toBe(emitters.length);
    for (const lamp of lamps) {
      const own = rooms.find((r) => r.id === lamp.roomId);
      expect(own, lamp.id).toBeDefined();
      if (!own) continue;
      for (const room of rooms.filter((r) => r.levelId === own.levelId)) {
        const lit = room === own || own.open?.includes(room.id);
        for (const point of floorPoints(room, lit ? 0 : 0.12))
          expect(share(lamp.bounds, point), `${lamp.id} on ${room.id}`).toBe(lit ? 1 : 0);
      }
    }
  });
});

describe('the pool and the room bounds', () => {
  it('gives each light the boxes of its emitter, an unlit light none, and clears them when it goes', () => {
    const boxes: RoomBounds[] = [{ low: [0, 0, 0], high: [4, 2.5, 4] }];
    const lights = new SceneLights(deviceLights(true));
    lights.setRig(rigFor({ kind: 'free' }));
    lights.update({
      emitters: [
        {
          id: 'a',
          position: [2, 2.25, 2],
          color: '#ffffff',
          intensity: 65,
          range: 4,
          roomId: 'a',
          bounds: boxes,
        },
      ],
      focus: [2, 1, 2],
    });
    const slot = lights.assignment.indexOf('a');
    const { lampRoomLow, lampRoomHigh } = roomBoundsUniforms;
    expect(lampRoomHigh.value[slot]?.toArray()).toEqual([4, 2.5, 4]);
    expect(lampRoomHigh.value[slot === 0 ? 1 : 0]?.x).toBeGreaterThan(1e5);
    lights.dispose();
    expect(lampRoomLow.value[slot]?.x).toBeLessThan(-1e5);
  });

  it('works with the contact shadows’ patch of the same chunk, in either order', () => {
    const three = {
      shadowmap_pars_fragment: ShaderChunk.shadowmap_pars_fragment,
      lights_fragment_begin: ShaderChunk.lights_fragment_begin,
    };
    const contactFirst = roomBoundsChunk(contactChunks(three).lights_fragment_begin);
    const boundsFirst = contactChunks({
      ...three,
      lights_fragment_begin: roomBoundsChunk(three.lights_fragment_begin),
    }).lights_fragment_begin;
    expect(contactFirst).toBe(boundsFirst);
    expect(contactFirst).toContain('lampRoomShare');
    expect(contactFirst).toContain('contactShadow( directionalShadowMatrix[ i ]');
  });
});

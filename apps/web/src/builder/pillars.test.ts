import { HomeModel, resolveFinish } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { furniture } from '../catalog/furniture';
import { collisions, createContext, createItem } from '../editor/operations';
import { accepted } from '../test/fixtures';
import { focusWallTops, FOCUS_CUT, FOCUS_HEIGHT } from '../views/focus';
import { buildHome, SURFACE_OFFSET, type WallFace } from './buildHome';
import { shellItems } from './drawList';
import { buildPillars, pointInWalls } from './pillars';
import { defaultVisibility, visibleScene, wholeVisibility } from './visibility';

const BREAST = 'souterrain-pillar-living-room-chimney';
const home = () => HomeModel.parse(structuredClone(realHomeJson));
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('expected a value');
  return value;
};
const round = (value: number) => Math.round(value * 1000) / 1000 || 0;
const planOf = (face: WallFace) => {
  const [cx, , cz] = face.center;
  const [c, s] = [Math.cos(face.rotationY), Math.sin(face.rotationY)];
  const xs = face.outline.map(([x, , z]) => round(cx + x * c + z * s));
  const zs = face.outline.map(([x, , z]) => round(cz - x * s + z * c));
  return { x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)] };
};
const heights = (face: WallFace) => {
  const ys = face.outline.map((p) => p[1]);
  return [Math.min(...ys), Math.max(...ys)];
};
const faceOf = (faces: WallFace[], name: string) =>
  must(faces.find((f) => f.id === `${BREAST}/${name}`));

describe('the chimney breast of the Living room', () => {
  const scene = buildHome(home());
  const faces = scene.wallFaces.filter((f) => f.wallId === BREAST);

  it('shows its west and south faces in brick from the floor to the ceiling, and its cut top', () => {
    expect(faces.map((f) => f.id)).toEqual([`${BREAST}/west`, `${BREAST}/south`, `${BREAST}/top`]);
    const [west, south, top] = ['west', 'south', 'top'].map((name) => faceOf(faces, name));
    expect(planOf(must(west))).toEqual({ x: [5.37, 5.37], z: [-5.79, -5.34] });
    expect(planOf(must(south))).toEqual({ x: [5.37, 5.92], z: [-5.34, -5.34] });
    expect(planOf(must(top))).toEqual({ x: [5.37, 5.92], z: [-5.79, -5.34] });
    for (const face of [must(west), must(south)]) {
      expect(face.part).toBe('front');
      expect(face.finish).toMatchObject({ finish: 'brick.red', tint: '#ffffff' });
      expect(face.roomId).toBe('souterrain-living-room');
      expect(heights(face)).toEqual([0, 2.35]);
      expect(face.center[1]).toBe(-2.6);
    }
    expect(must(top).part).toBe('top');
    expect(must(top).finish.finish).toBe('cut.dark');
    expect(heights(must(top))).toEqual([2.35, 2.35]);
  });

  it('faces outwards: the west face to the west, the south face to the south', () => {
    const normal = (face: WallFace) => {
      const [c, s] = [Math.cos(face.rotationY), Math.sin(face.rotationY)];
      return [round(s), round(c)];
    };
    expect(normal(faceOf(faces, 'west'))).toEqual([-1, 0]);
    expect(normal(faceOf(faces, 'south'))).toEqual([0, 1]);
  });

  it('wraps the bricks round its corner: the south face goes on where the west face ends', () => {
    const [west, south] = [faceOf(faces, 'west'), faceOf(faces, 'south')];
    expect(west.uv.origin.map(round)).toEqual([5.37, -2.6, -5.79]);
    expect([west.uv.u, west.uv.v]).toEqual([
      [0, 0, 1],
      [0, 1, 0],
    ]);
    expect(south.uv.u).toEqual([1, 0, 0]);
    expect(south.uv.v).toEqual([0, 1, 0]);
    expect(south.uv.origin.map(round)).toEqual([round(5.37 - 0.45), -2.6, -5.34]);
  });

  it('is one solid of the level and the apartment, drawn in brick and hidden with them', () => {
    const solid = must(scene.walls.find((w) => w.wallId === BREAST));
    expect(solid).toMatchObject({
      id: `${BREAST}:0:full`,
      levelId: 'souterrain',
      apartmentId: 'apt-souterrain',
      kind: 'interior',
    });
    expect(solid.center.map(round)).toEqual([5.645, round(-2.6 + 2.35 / 2), -5.565]);
    expect(solid.size.map(round)).toEqual([0.45, 2.35, 0.55]);
    const drawn = shellItems(scene).filter((item) => item.id.startsWith(BREAST));
    expect(
      drawn.map((item) => [item.id.slice(BREAST.length), item.finish, item.group.kind]),
    ).toEqual([
      ['/west', 'brick.red', 'level'],
      ['/south', 'brick.red', 'level'],
      ['/top', 'cut.dark', 'cut'],
    ]);
    const shown = (visibility: Parameters<typeof visibleScene>[1]) =>
      visibleScene(scene, visibility)
        .wallFaces.filter((f) => f.wallId === BREAST)
        .map((f) => f.id.slice(BREAST.length));
    expect(shown(defaultVisibility(scene))).toEqual(['/west', '/south', '/top']);
    expect(shown(wholeVisibility(scene))).toEqual(['/west', '/south']);
    expect(shown({ ...wholeVisibility(scene), hiddenApartments: ['apt-souterrain'] })).toEqual([]);
    expect(shown({ ...wholeVisibility(scene), hiddenLevels: ['souterrain'] })).toEqual([]);
  });

  it('draws nothing inside the walls behind it and has no skirting under its brick', () => {
    expect(faces.some((f) => f.id.endsWith('/east') || f.id.endsWith('/north'))).toBe(false);
    expect(scene.skirting.filter((b) => b.wallId === BREAST)).toEqual([]);
  });

  it('leaves every wall around it as it was', () => {
    const without = home();
    delete without.pillars;
    const bare = buildHome(without);
    const others = <T extends { wallId: string }>(list: T[]) =>
      list.filter((item) => item.wallId !== BREAST);
    expect(others(scene.wallFaces)).toEqual(bare.wallFaces);
    expect(others(scene.walls)).toEqual(bare.walls);
    expect(others(scene.skirting)).toEqual(bare.skirting);
    expect(buildPillars(without, undefined, SURFACE_OFFSET)).toEqual({
      walls: [],
      wallFaces: [],
      skirting: [],
    });
  });

  it('is cut with the inner walls in the apartment focus, and keeps its brick below the cut', () => {
    const model = home();
    const tops = focusWallTops(model, 'souterrain');
    expect(tops.get(BREAST)).toBe(FOCUS_HEIGHT.inner);
    const cut = buildHome(model, undefined, { tops, finish: FOCUS_CUT });
    const cutFaces = cut.wallFaces.filter((f) => f.wallId === BREAST);
    expect(heights(faceOf(cutFaces, 'west'))).toEqual([0, FOCUS_HEIGHT.inner]);
    expect(heights(faceOf(cutFaces, 'south'))).toEqual([0, FOCUS_HEIGHT.inner]);
    expect(faceOf(cutFaces, 'south').finish.finish).toBe('brick.red');
    expect(faceOf(cutFaces, 'top').finish).toEqual(FOCUS_CUT);
    expect(heights(faceOf(cutFaces, 'top'))).toEqual([FOCUS_HEIGHT.inner, FOCUS_HEIGHT.inner]);
    const solid = must(cut.walls.find((w) => w.wallId === BREAST));
    expect(solid.size[1]).toBe(FOCUS_HEIGHT.inner);
    expect(solid.center[1]).toBeCloseTo(-2.6 + FOCUS_HEIGHT.inner / 2);
    const uncut = buildHome(model, undefined, { tops: new Map(), finish: FOCUS_CUT });
    const whole = faceOf(
      uncut.wallFaces.filter((f) => f.wallId === BREAST),
      'top',
    );
    expect(whole.finish.finish).toBe('cut.dark');
    expect(heights(whole)).toEqual([2.35, 2.35]);
  });
});

describe('a pillar without a finish of its own', () => {
  const plain = home();
  const pillar = must(plain.pillars?.[0]);
  delete pillar.finish;
  const built = buildHome(plain);
  const own = built.wallFaces.filter((f) => f.wallId === BREAST && f.part !== 'top');

  it('takes the paint of the room it stands in', () => {
    const room = must(
      built.wallFaces.find(
        (f) => f.roomId === 'souterrain-living-room' && f.part === 'front' && f.wallId !== BREAST,
      ),
    );
    expect(own.map((f) => f.id)).toEqual([`${BREAST}/west`, `${BREAST}/south`]);
    for (const face of own) expect(face.finish).toEqual(room.finish);
  });

  it('has the skirting of the room along the faces that show', () => {
    const boards = built.skirting.filter((b) => b.wallId === BREAST);
    expect(boards.map((b) => b.id)).toEqual([
      `${BREAST}/skirting:west`,
      `${BREAST}/skirting:south`,
    ]);
    const [west, south] = boards.map(must);
    const other = must(built.skirting.find((b) => b.wallId !== BREAST));
    expect(must(west)).toMatchObject({
      roomId: 'souterrain-living-room',
      levelId: 'souterrain',
      apartmentId: 'apt-souterrain',
      finish: other.finish,
    });
    expect(must(west).center.map(round)).toEqual([5.364, round(other.center[1]), -5.565]);
    expect(must(west).size.map(round)).toEqual([0.474, round(other.size[1]), 0.012]);
    expect(must(south).center.map(round)).toEqual([5.645, round(other.center[1]), -5.334]);
    expect(must(south).size.map(round)).toEqual([0.574, round(other.size[1]), 0.012]);
  });

  it('standing free on a level that is not modelled inside, shows four plain faces and no skirting', () => {
    const model = home();
    const free = must(model.pillars?.[0]);
    delete free.finish;
    delete free.apartmentId;
    Object.assign(free, { levelId: 'ground-floor', x: { ...free.x, value: 3 } });
    Object.assign(free, { z: { ...free.z, value: -3 } });
    const { wallFaces, skirting, walls } = buildPillars(model, undefined, SURFACE_OFFSET);
    expect(wallFaces.map((f) => f.id.slice(BREAST.length))).toEqual([
      '/west',
      '/south',
      '/east',
      '/north',
      '/top',
    ]);
    expect(skirting).toEqual([]);
    expect(must(walls[0])).not.toHaveProperty('apartmentId');
    expect(must(wallFaces[0]).center[1]).toBe(0);
    model.rooms = model.rooms.filter((r) => r.levelId !== 'ground-floor');
    const bare = buildPillars(model, undefined, SURFACE_OFFSET);
    expect(must(bare.wallFaces[0]).finish).toEqual(
      resolveFinish(undefined, { finish: 'paint.plain' }),
    );
    expect(must(bare.wallFaces[0])).not.toHaveProperty('roomId');
    Object.assign(free, { levelId: 'nowhere' });
    expect(buildPillars(model, undefined, SURFACE_OFFSET).wallFaces).toEqual([]);
  });
});

describe('what stands and walks around the chimney breast', () => {
  it('a point is in a wall of its level only, and never in the wall that asks', () => {
    const model = home();
    const wall = must(model.walls.find((w) => w.id === 'souterrain-wall-corridor-living-room'));
    expect(pointInWalls(model.walls, [4, -5.91], 'souterrain')).toBe(true);
    expect(pointInWalls(model.walls, [4, -5.91], 'ground-floor')).toBe(false);
    expect(pointInWalls(model.walls, [4, -5.91], 'souterrain', wall)).toBe(false);
    expect(pointInWalls(model.walls, [4, -5.5], 'souterrain')).toBe(false);
  });

  it('furniture pushed into the corner collides with it', () => {
    const ctx = createContext(home(), furniture);
    const bed = accepted(
      createItem(ctx, [], {
        id: 'a',
        typeId: 'furniture.bed',
        levelId: 'souterrain',
        roomId: 'souterrain-living-room',
      }),
    );
    const at = (x: number, z: number) => [{ ...bed, position: { x, z } }];
    expect(collisions(ctx, at(5, -5)).get('a')?.wallIds).toContain(BREAST);
    expect(collisions(ctx, at(3, -3)).get('a')?.wallIds ?? []).not.toContain(BREAST);
  });
});

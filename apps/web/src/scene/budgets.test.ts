import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { groupShown, scenePieceDraws, shellItems } from '../builder/drawList';
import {
  defaultVisibility,
  showUpTo,
  wholeVisibility,
  type Visibility,
} from '../builder/visibility';
import { figureDrawCalls, figureLayout } from '../agents/figure-layout';
import type { Track } from '../agents/live-tracks';
import { furniture } from '../catalog/furniture';
import { partBatches } from './PartsMesh';
import { createContext, defaultSettings } from '../editor/operations';
import { batches } from './batches';
import { BUDGETS } from '../quality/perfReport';
import { capSolids, furnitureItems, homeItems } from '../views/caps';
import {
  furnitureMerger,
  materialBatchKey,
  mergeable,
  type FurnitureMerger,
} from './furnitureBatches';
import { furnitureDraws } from './FurnitureLayer';
import { furnitureViews } from './furnitureViews';
import {
  Group,
  Mesh,
  Object3D,
  PerspectiveCamera,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import {
  drawFarBy,
  FAR_HOOKS,
  farChosen,
  farDetailOf,
  farFor,
  pixelsPerMetre,
} from '../graphics/farDetail';
import { edgeTufts, meshTriangles } from '../beautiful/tufts';
import { initialCamera } from './SceneCanvas';
import { modelRow } from '../models/assets';
import type { Batch } from './batches';
import { walkVisibility } from '../walk/visibility';
import { roomDraw } from './roomSight';
import { visibilityRooms } from './roomVisibility';

const DRAW_CALLS = BUDGETS.drawCalls;
const TRIANGLES_WHOLE = BUDGETS.trianglesWhole;
const TRIANGLES_PER_PIECE = BUDGETS.trianglesPerPiece;
const OTHER_DRAW_CALLS = 8;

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
const shell = batches(shellItems(scene));
const pieceDraws = scenePieceDraws(scene).map((p) => ({ ...p, meshes: partBatches(p.parts) }));

const mergedMeshesCounted = (): FurnitureMerger => ({
  of: (placed) => [
    ...new Map(
      placed.filter((p) => mergeable(p.batch)).map((p) => [materialBatchKey(p.batch), p.batch]),
    ).values(),
  ],
  sweep() {},
  dispose() {},
});

function frame(v: Visibility, selectedId?: string, merger: FurnitureMerger = furnitureMerger()) {
  const shellShown = shell.filter((b) => groupShown(b.group, scene, v));
  const piecesShown = pieceDraws.filter((p) => groupShown(p.group, scene, v));
  const views = furnitureViews(ctx, items, scene, v, selectedId);
  const { draws, merged } = furnitureDraws(views, merger);
  const own = draws.flatMap((d) =>
    [...d.fixed, ...d.moving].filter((b) => !d.merged || !mergeable(b)),
  );
  const meshes = [...shellShown, ...piecesShown.flatMap((p) => p.meshes), ...merged, ...own];
  const firstView = firstViewCamera();
  const drawn = (m: Batch) => {
    const far = farDetailOf(m.geometry);
    return far && farFor(PLACED, m.geometry, firstView, VIEW.height) ? far.triangles : m.triangles;
  };
  return {
    shell: shellShown.length,
    pieces: piecesShown.length,
    pieceMeshes: piecesShown.reduce((n, p) => n + p.meshes.length, 0),
    placements: views.length,
    placementMeshes: merged.length + own.length,
    placementParts: views.reduce((n, f) => n + f.parts.length, 0),
    mergedMeshes: merged.length,
    drawCalls: meshes.length + OTHER_DRAW_CALLS,
    triangles: meshes.reduce((n, m) => n + m.triangles, 0),
    firstViewTriangles: [...shellShown, ...piecesShown.flatMap((p) => p.meshes), ...merged].reduce(
      (n, m) => n + drawn(m),
      own.reduce((n, m) => n + m.triangles, 0),
    ),
  };
}

const VIEW = { width: 1280, height: 800 };
const PLACED = new Object3D();

function firstViewCamera() {
  const camera = new PerspectiveCamera(45, VIEW.width / VIEW.height);
  camera.position.set(...initialCamera(scene.bounds, VIEW.width / VIEW.height));
  camera.updateMatrixWorld();
  return camera;
}

function modelTriangles() {
  const camera = firstViewCamera();
  const cats = (model.actors ?? []).map((actor) => {
    const stand = modelRow(actor.model)?.poses.stand;
    if (!stand?.far) throw new Error(`${actor.model} has no far mesh`);
    const level = scene.levels.find((l) => l.id === actor.rest.levelId);
    const at = new Vector3(actor.rest.at.x.value, level?.elevation ?? 0, actor.rest.at.z.value);
    const px =
      stand.far.error * pixelsPerMetre(camera, VIEW.height, at.distanceTo(camera.position));
    return farChosen(px) ? stand.far.triangles : stand.triangles;
  });
  const pixy = modelRow('electric.emeet-pixy')?.poses.rest?.triangles ?? 0;
  const pixies = items.filter((item) => item.typeId === 'electric.emeet-pixy').length;
  return { cats, all: cats.reduce((n, t) => n + t, 0) + pixies * pixy };
}

const TUFT_TRIANGLES = 8;

const SIZED = { getDrawingBufferSize: (v: Vector2) => v.set(VIEW.width, VIEW.height) };

function drawnTriangles(geometry: BufferGeometry, camera: PerspectiveCamera): number {
  const mesh = new Mesh(geometry);
  const args = [
    SIZED as never,
    undefined as never,
    camera,
    geometry,
    mesh.material as never,
    new Group(),
  ] as const;
  FAR_HOOKS.onBeforeRender.call(mesh, ...args);
  const triangles = (geometry.index?.count ?? 0) / 3;
  FAR_HOOKS.onAfterRender.call(mesh, ...args);
  return triangles;
}

function walkCameras(room: { outline: readonly (readonly [number, number])[]; floor: number }) {
  const xs = room.outline.map(([x]) => x);
  const zs = room.outline.map(([, z]) => z);
  const eye = new Vector3(
    (Math.min(...xs) + Math.max(...xs)) / 2,
    room.floor + 1.6,
    (Math.min(...zs) + Math.max(...zs)) / 2,
  );
  return [...Array(8).keys()].map((k) => {
    const camera = new PerspectiveCamera(60, VIEW.width / VIEW.height, 0.05, 100);
    camera.position.copy(eye);
    const yaw = (k * Math.PI) / 4;
    camera.lookAt(eye.clone().add(new Vector3(Math.cos(yaw), 0, Math.sin(yaw))));
    camera.updateMatrixWorld();
    return camera;
  });
}

const edgeTuftTriangles = () =>
  shell
    .filter((b) => b.finish === 'grass.lawn')
    .reduce((n, b) => n + edgeTufts(meshTriangles(new Mesh(b.geometry))).length, 0) *
  TUFT_TRIANGLES;

describe('draw-call and triangle budgets of "Our home"', () => {
  it('has placements in its seed', () => {
    expect(items.length).toBeGreaterThan(20);
  });

  it.each([
    ['default', defaultVisibility(scene)],
    ['whole', wholeVisibility(scene)],
  ] as const)('the %s view is within the draw-call budget of a phone', (name, v) => {
    const f = frame(v);
    const { phone, desktop } = DRAW_CALLS[name];
    expect(f.drawCalls).toBeLessThanOrEqual(phone);
    expect(f.drawCalls).toBeLessThanOrEqual(desktop);
  });

  it('a selected piece, drawn on its own, keeps the default view within the budget', () => {
    const v = defaultVisibility(scene);
    const unselected = frame(v).drawCalls;
    expect(frame(v, undefined, mergedMeshesCounted()).drawCalls).toBe(unselected);
    const worst = Math.max(
      ...items.map((item) => frame(v, item.id, mergedMeshesCounted()).drawCalls),
    );
    expect(worst).toBeGreaterThan(unselected);
    expect(worst).toBeLessThanOrEqual(DRAW_CALLS.default.phone);
  });

  it('the furniture of the default view draws as fewer meshes than it has pieces', () => {
    const f = frame(defaultVisibility(scene));
    expect(f.placements).toBeGreaterThan(50);
    expect(f.placementMeshes * 2).toBeLessThan(f.placements);
  });

  it('the whole house with a section is within the draw-call budget of a phone', () => {
    const v = wholeVisibility(scene);
    const counted = [
      ...capSolids(homeItems(scene)),
      ...capSolids(furnitureItems(furnitureViews(ctx, items, scene, v))),
    ].filter((s) => !s.group || groupShown(s.group, scene, v));
    const caps = new Set(counted.map((s) => s.cap)).size;
    const drawCalls = frame(v).drawCalls + counted.length * 2 + caps + 1;
    expect(counted.length).toBeGreaterThan(5);
    expect(drawCalls).toBeLessThanOrEqual(DRAW_CALLS.whole.phone);
  });

  it('the whole house is within the triangle budget', () => {
    expect(frame(wholeVisibility(scene)).triangles).toBeLessThanOrEqual(TRIANGLES_WHOLE);
  });

  it('the whole house seen from the first view, with its cats and tufts, is within the triangle budget in both tiers', () => {
    const { cats, all } = modelTriangles();
    expect(cats).toEqual([modelRow('cat.chili')?.poses.stand?.far?.triangles, expect.any(Number)]);
    expect(cats[1]).toBe(cats[0]);
    const whole = frame(wholeVisibility(scene));
    expect(whole.firstViewTriangles).toBeLessThan(whole.triangles);
    const fast = whole.firstViewTriangles + all;
    const beautiful = fast + edgeTuftTriangles();
    expect(edgeTuftTriangles()).toBeGreaterThan(0);
    expect(fast).toBeLessThanOrEqual(TRIANGLES_WHOLE);
    expect(beautiful).toBeLessThanOrEqual(TRIANGLES_WHOLE);
  });

  it('every placed type at its default size and every piece of the home is within a piece\u2019s triangles', () => {
    for (const type of furniture.categories.flatMap((c) => c.types)) {
      const triangles = partBatches(furniture.resolve(type.id)!.parts).reduce(
        (n, m) => n + m.triangles,
        0,
      );
      expect(triangles, type.id).toBeLessThanOrEqual(TRIANGLES_PER_PIECE);
    }
    for (const piece of pieceDraws) {
      const triangles = piece.meshes.reduce((n, m) => n + m.triangles, 0);
      expect(triangles, piece.id).toBeLessThanOrEqual(TRIANGLES_PER_PIECE);
    }
  });

  it('merging cut the meshes of the default view at least fivefold', () => {
    const v = defaultVisibility(scene);
    const before =
      shellItems(scene).filter((i) => groupShown(i.group, scene, v)).length +
      pieceDraws
        .filter((p) => groupShown(p.group, scene, v))
        .reduce((n, p) => n + p.parts.length, 0) +
      frame(v).placementParts;
    expect(before).toBeGreaterThan(600);
    expect(frame(v).drawCalls * 5).toBeLessThan(before);
  });

  it('a walk through the souterrain draws the furniture of the rooms it sees: fewer triangles, no more draw calls', () => {
    const v = walkVisibility(scene, defaultVisibility(scene), 'first', 'souterrain');
    const { merged } = furnitureDraws(furnitureViews(ctx, items, scene, v), furnitureMerger());
    const rooms = visibilityRooms(scene);
    const souterrain = rooms.rooms.filter((r) => r.levelId === 'souterrain');
    expect(souterrain.length).toBe(8);
    for (const room of souterrain) {
      const shares = walkCameras(room).map((camera) => {
        drawFarBy(undefined);
        const counted = merged.map((m) => drawnTriangles(m.geometry, camera));
        drawFarBy(roomDraw(rooms, camera));
        const culled = merged.map((m) => drawnTriangles(m.geometry, camera));
        drawFarBy(undefined);
        culled.forEach((n, i) => expect(n, room.id).toBeLessThanOrEqual(counted[i] ?? 0));
        expect(culled.filter((n) => n > 0).length).toBeLessThanOrEqual(merged.length);
        const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
        return sum(culled) / sum(counted);
      });
      expect(Math.min(...shares), room.id).toBeLessThan(0.6);
    }
  });

  it("the Agent HQ's floors with their agents' figures are within the draw-call budget of a phone", () => {
    const track = (n: number): Track => ({
      entityId: `agent-${n}`,
      name: `${n}`,
      spotId: 's',
      activity: 'code',
      rest: { x: 0, y: 0, z: 0, yaw: 0, levelId: 'ground-floor', posture: 'sit' },
    });
    const counts = [1, 2, 3, 8].flatMap((n) =>
      [false, true].map((people) =>
        figureDrawCalls(figureLayout([...Array(n).keys()].map(track), people)),
      ),
    );
    const most = Math.max(...counts);
    expect(counts).toEqual([5, 1, 10, 2, 5, 3, 5, 8]);
    expect(most).toBe(10);
    const first = defaultVisibility(scene);
    const lowest = Math.min(...scene.levels.map(({ index }) => index));
    expect(scene.levels.find(({ index }) => index === lowest)?.id).toBe('souterrain');
    expect(frame(first).drawCalls + most).toBeLessThanOrEqual(DRAW_CALLS.default.phone);
    for (const level of scene.levels) {
      const v = showUpTo(scene, first, level.index);
      const drawCalls = frame(v).drawCalls + most;
      expect(drawCalls, level.id).toBeLessThanOrEqual(DRAW_CALLS.whole.phone);
    }
  });
});

import { HomeModel, HomeSeed } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Group, Mesh, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { wholeVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import { seenWhile, UNSEEN } from '../lighting/unseen';
import { ceilingLightsSplit, isCeilingLight } from './ceilingLights';
import type { FurnitureHandlers, FurnitureView } from './FurnitureLayer';
import { furnitureViews } from './furnitureViews';
import { PlacedFurniture } from './PlacedFurniture';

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
const views = furnitureViews(ctx, items, scene, wholeVisibility(scene));
const typeOf = new Map<string, string>(items.map((i) => [i.id, i.typeId]));
const lights = views.filter((v) => typeOf.get(v.id) === 'fixture.downlight').slice(0, 3);
const [first, second] = lights;
if (first === undefined || second === undefined) throw new Error('the seed has no two downlights');
const others = views.filter((v) => !isCeilingLight(v)).slice(0, 3);

const handlers = (): FurnitureHandlers => ({
  onSelect: vi.fn(),
  onMoveStart: vi.fn(),
  onMove: vi.fn(),
  onRotateStart: vi.fn(),
  onRotate: vi.fn(),
  onDragEnd: vi.fn(),
});

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;
type Node = Renderer['scene'];

function drawn(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const meshes = (root: Object3D) => {
  const found: Object3D[] = [];
  root.traverse((o) => {
    if ((o as Partial<Mesh>).isMesh === true) found.push(o);
  });
  return found as Mesh[];
};

const triangles = (list: readonly Mesh[]) =>
  list.reduce(
    (n, m) => n + (m.geometry.getIndex()?.count ?? m.geometry.getAttribute('position').count) / 3,
    0,
  );

const drawnTriangles = (root: Object3D) => triangles(meshes(root).filter(drawn));

const place = (list: readonly FurnitureView[], ceilingLights: boolean) =>
  ReactThreeTestRenderer.create(
    <PlacedFurniture items={list} ceilingLights={ceilingLights} handlers={handlers()} />,
  );

const root = (renderer: Renderer): Object3D => renderer.scene.instance;

function unseenGroup(renderer: Renderer): Node {
  const found = renderer.scene.findAll(
    (n) => n.instance instanceof Group && n.instance.userData[UNSEEN] === true,
  );
  expect(found).toHaveLength(1);
  const group = found[0];
  if (group === undefined) throw new Error('no unseen group');
  return group;
}

const unseenGroups = (renderer: Renderer) =>
  renderer.scene.findAll(
    (n) => n.instance instanceof Group && n.instance.userData[UNSEEN] === true,
  );

function listeners(node: Node): string[] {
  const own = Object.keys(node.props).filter((p) => /^on(Pointer|Click)/.test(p));
  return [...own, ...node.children.flatMap(listeners)];
}

describe('ceiling lights', () => {
  it('are the pieces under the ceiling that give light: the downlights and the ceiling panel, not a smoke detector, a radiator or a floor lamp', () => {
    const giving = ['fixture.ceiling-panel', 'fixture.downlight'];
    const found = new Set(views.filter(isCeilingLight).map((v) => typeOf.get(v.id)));
    expect([...found].sort()).toEqual(giving);
    expect(views.filter(isCeilingLight)).toHaveLength(
      items.filter((i) => giving.includes(i.typeId)).length,
    );
    expect(views.some((v) => typeOf.get(v.id) === 'fixture.smoke-detector')).toBe(true);
    expect(lights).toHaveLength(3);
    expect(lights.every((l) => l.mounting === 'ceiling' && (l.emitters?.length ?? 0) > 0)).toBe(
      true,
    );
    expect(views.some((v) => typeOf.get(v.id) === 'furniture.floor-lamp')).toBe(true);
    expect(views.some((v) => typeOf.get(v.id) === 'fixture.radiator')).toBe(true);
  });

  it('are split from the drawn pieces only while hidden, and a selected one stays drawn', () => {
    const all = [...others, ...lights];
    expect(ceilingLightsSplit(all, true)).toEqual({ drawn: all, unseen: [] });
    expect(ceilingLightsSplit(all, false)).toEqual({ drawn: others, unseen: lights });
    const chosen = { ...second, selected: true };
    const split = ceilingLightsSplit([...others, first, chosen], false);
    expect(split.drawn).toEqual([...others, chosen]);
    expect(split.unseen).toEqual([first]);
  });

  it('hidden: their meshes are not drawn, so they cast no shadow, hide nothing and take no pointer', async () => {
    const all = [...others, ...lights];
    const hidden = await place(all, false);
    const alone = await place(others, true);
    const group = unseenGroup(hidden);
    const instance: Object3D = group.instance;
    expect(instance.visible).toBe(false);
    expect(meshes(instance).length).toBeGreaterThan(0);
    expect(meshes(instance).filter(drawn)).toEqual([]);
    expect(listeners(group)).toEqual([]);
    expect(drawnTriangles(root(hidden))).toBe(drawnTriangles(root(alone)));
    expect(listeners(hidden.scene).length).toBeGreaterThan(0);
  });

  it('shown: they are drawn and pickable as before, and nothing is left hidden', async () => {
    const all = [...others, ...lights];
    const shown = await place(all, true);
    expect(unseenGroups(shown)).toEqual([]);
    expect(drawnTriangles(root(shown))).toBeGreaterThan(
      drawnTriangles(root(await place(others, true))),
    );
    const lightsOnly = await place(lights, true);
    expect(listeners(lightsOnly.scene)).toContain('onPointerDown');
  });

  it('hidden: the light captures of the room (probe, reflections) still see them, and they hide again after', async () => {
    const all = [...others, ...lights];
    const hidden = await place(all, false);
    const shown = await place(all, true);
    const during = seenWhile(root(hidden), () => drawnTriangles(root(hidden)));
    expect(during).toBe(drawnTriangles(root(shown)));
    expect(drawnTriangles(root(hidden))).toBe(drawnTriangles(root(await place(others, true))));
    expect(() =>
      seenWhile(root(hidden), () => {
        throw new Error('capture failed');
      }),
    ).toThrow('capture failed');
    expect(unseenGroup(hidden).instance.visible).toBe(false);
  });
});

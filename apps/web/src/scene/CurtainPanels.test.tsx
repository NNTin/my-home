import { HomeModel, HomeSeed, type ParamValues } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Mesh, Object3D } from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { curtainOf, curtainStore } from '../curtains/curtainState';
import { finishMaterials } from '../finishes/materials';
import { FrameGovernor } from '../quality/governor';
import { CURTAIN_SPRING, springTo } from './CurtainPanels';
import { FrameContext, type FrameControl } from './frameControl';
import { ShellMeshes } from './ShellMeshes';

vi.mock('../builder/buildHome', async (original) => {
  const actual = await original<typeof import('../builder/buildHome')>();
  return { ...actual, buildHome: vi.fn(actual.buildHome) };
});

const SOUTH = 'window-souterrain-living-room-south';
const SOUTH_EAST = 'window-souterrain-living-room-south-east';

describe('the curtain spring', () => {
  const travel = (from: number, to: number) => {
    let spring = { at: from, speed: 0 };
    let seconds = 0;
    let furthest = from;
    while (spring.at !== to && seconds < 5) {
      spring = springTo(spring, to, 1 / 60);
      seconds += 1 / 60;
      furthest = to > from ? Math.max(furthest, spring.at) : Math.min(furthest, spring.at);
    }
    return { seconds, furthest };
  };

  it('takes about 0.6 s for the full travel, and comes to rest exactly on the value', () => {
    const { seconds } = travel(0, 1);
    expect(seconds).toBeGreaterThan(0.45);
    expect(seconds).toBeLessThan(0.8);
    expect(CURTAIN_SPRING).toBeGreaterThan(0);
  });

  it('never swings past the value', () => {
    expect(travel(0, 1).furthest).toBeLessThanOrEqual(1);
    expect(travel(1, 0.2).furthest).toBeGreaterThanOrEqual(0.2);
  });
});

describe('curtain meshes in the scene', () => {
  const model = HomeModel.parse(structuredClone(homeJson));
  const seed = HomeSeed.parse(structuredClone(seedJson));
  const overrides = new Map<string, ParamValues>(
    seed.openingOverrides.map((o) => [o.useId, o.params]),
  );
  const scene = buildHome(model, overrides);
  const opening = (id: string) => {
    const found = scene.openings.find((o) => o.id === id);
    if (!found) throw new Error(`${id} is in the home`);
    return found;
  };
  const governor = new FrameGovernor();
  const setMoving = vi.spyOn(governor, 'setMoving');
  const curtainsMoving = () =>
    setMoving.mock.calls.filter(([source]) => source === 'curtains').at(-1)?.[1] === true;
  const frame: FrameControl = {
    governor,
    castersChanged: vi.fn(),
    materialsChanged: vi.fn(),
    finishes: finishMaterials('phone'),
    finishShown: vi.fn(),
    cameraJumped: vi.fn(),
    useStencil: vi.fn(),
    beautifulReady: () => Promise.resolve(false),
    idle: () => Promise.resolve(),
    drawNow: vi.fn(),
    askLights: vi.fn(),
    baking: () => false,
  };
  const attribute = () => document.documentElement.getAttribute('data-app-curtains');

  afterAll(() => curtainStore.clear());

  const meshesOf = (root: Object3D) => {
    const meshes: Mesh[] = [];
    root.traverse((o) => {
      if ('isMesh' in o) meshes.push(o as Mesh);
    });
    return meshes;
  };

  it('moves only that window’s panels, without building the house again', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <FrameContext.Provider value={frame}>
        <ShellMeshes scene={scene} />
      </FrameContext.Provider>,
    );
    expect(attribute()).toBe('still');
    const root = renderer.scene.instance;
    const before = new Map(meshesOf(root).map((m) => [m, m.geometry]));
    const built = vi.mocked(buildHome).mock.calls.length;

    const south = curtainOf(opening(SOUTH));
    if (!south) throw new Error('the south window hangs a curtain');
    await ReactThreeTestRenderer.act(async () => void curtainStore.set(south, 1));
    await ReactThreeTestRenderer.act(() => renderer.advanceFrames(3, 1 / 60));
    expect(attribute()).toBe('moving');
    expect(curtainsMoving()).toBe(true);
    for (let step = 0; step < 60; step += 1)
      await ReactThreeTestRenderer.act(() => renderer.advanceFrames(1, 1 / 60));
    expect(attribute()).toBe('still');
    expect(curtainsMoving()).toBe(false);

    const after = meshesOf(root);
    const changed = after.filter((m) => before.get(m) !== m.geometry);
    expect(changed.length).toBeGreaterThan(0);
    const owners = new Set(changed.map((m) => m.parent?.parent));
    expect(owners.size).toBe(1);
    const [owner] = owners;
    expect(owner?.position.toArray()).toEqual(opening(SOUTH).center);
    expect(after.length).toBe(before.size);
    expect(vi.mocked(buildHome).mock.calls.length).toBe(built);

    const southEast = curtainOf(opening(SOUTH_EAST));
    expect(southEast && curtainStore.of(southEast)).toBe(0);
    await renderer.unmount();
    expect(attribute()).toBeNull();
  });
});

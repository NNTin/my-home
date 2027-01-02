import { HomeModel, HomeSeed } from '@my-home/shared';
import type { LiveEntity } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { seedItem } from '../test/fixtures';
import { InstancedMesh, Mesh, SkinnedMesh, type MeshStandardMaterial } from 'three';
import { modelRow } from '../models/assets';
import { loadModel } from '../models/load';
import { testModel } from '../test/models';
import { FIGURE, LOOP_FPS, WALK_FPS } from './figure';
import { figureDrawCalls, figureLayout } from './figure-layout';
import { LiveAgents } from './live-agents';
import type { Track } from './live-tracks';

vi.mock('../models/load', () => ({
  loadModel: vi.fn(async () => {
    throw new Error('no model in a test');
  }),
}));

const home = HomeModel.parse(structuredClone(realHomeJson));
const items = HomeSeed.parse(realSeedJson).placements.map(seedItem);
const scene = buildHome(home);
const inputs = { model: home, ctx: createContext(home, furniture), items };

const agent = (spotId: string, x: number, z: number, slot = 1): LiveEntity => ({
  entityId: `agent-0000${slot}`,
  category: 'agent',
  source: 'synthetic',
  pose: { position: { x, y: 0, z }, yaw: 0, levelId: 'ground-floor' },
  agent: { slot, role: 'worker', activity: 'code', spotId },
  updatedAt: '2026-12-28T10:00:00.000Z',
});

describe('the live agents', () => {
  it('draws Ada seated at her desk, and puts her at the next spot while the nav is not built', async () => {
    const props = { snapshot: 1, inputs, scene };
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents entities={[agent('ground-floor-desk-1:1', 3.6, -9.53)]} {...props} />,
    );
    await renderer.advanceFrames(1, 16);
    const [layer] = renderer.scene.children;
    const [ada] = layer?.children ?? [];
    expect(ada?.instance.name).toBe('Ada');
    expect(ada?.instance.position.toArray()).toEqual([3.6, 0, -9.53]);
    const body = ada?.children.find(({ instance }) => instance.name === 'body')?.instance;
    expect(body?.matrix.elements[13]).toBeCloseTo(
      FIGURE.sit.lift + FIGURE.radius + FIGURE.body / 2,
    );
    expect(ada?.children).toHaveLength(5);
    await renderer.update(
      <LiveAgents entities={[agent('ground-floor-sofa-1:1', 4.74, -3.83)]} {...props} />,
    );
    await renderer.advanceFrames(1, 16);
    expect(renderer.scene.children[0]?.children[0]?.instance.position.toArray()).toEqual([
      4.74, 0, -3.83,
    ]);
    await renderer.unmount();
  });

  it('draws each agent as Ada once her model has loaded: one skinned mesh a person, none instanced', async () => {
    const ada = modelRow('person.ada');
    if (!ada) throw new Error('Missing Ada');
    vi.mocked(loadModel).mockResolvedValueOnce({ ...testModel(), row: ada });
    const props = { snapshot: 1, inputs, scene };
    const three = [
      agent('ground-floor-desk-1:1', 3.6, -9.53),
      agent('ground-floor-desk-2:1', 5, -9.5, 2),
      agent('ground-floor-desk-3:1', 6, -9.5, 3),
    ];
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents entities={three} device="phone" {...props} />,
    );
    await renderer.advanceFrames(2, 16);
    expect(vi.mocked(loadModel)).toHaveBeenCalledWith('person.ada', 'phone');
    const layer = renderer.scene.children[0]?.children ?? [];
    expect(layer.map(({ instance }) => instance.name)).toEqual(['Ada', 'Bo', 'Cy']);
    for (const person of layer) {
      let skinned = 0;
      person.instance.traverse((node) => {
        if (node instanceof SkinnedMesh) skinned += 1;
        expect(node).not.toBeInstanceOf(InstancedMesh);
      });
      expect(skinned).toBeGreaterThan(0);
      expect(person.children.map(({ instance }) => instance.name)).not.toContain('body');
    }
    await renderer.unmount();
  });

  it('draws up to two figures as their own meshes and more as one instanced mesh per part', async () => {
    const props = { snapshot: 1, inputs, scene };
    const two = [
      agent('ground-floor-desk-1:1', 3.6, -9.53),
      agent('ground-floor-desk-2:1', 5, -9.5, 2),
    ];
    const renderer = await ReactThreeTestRenderer.create(<LiveAgents entities={two} {...props} />);
    await renderer.advanceFrames(1, 16);
    const layer = () => renderer.scene.children[0]?.children ?? [];
    expect(layer().map(({ instance }) => instance.name)).toEqual(['Ada', 'Bo']);
    const three = [...two, agent('ground-floor-desk-3:1', 6, -9.5, 3)];
    await renderer.update(<LiveAgents entities={three} {...props} />);
    await renderer.advanceFrames(1, 16);
    const [instanced] = layer();
    const parts = instanced?.children.map(({ instance }) => instance) ?? [];
    expect(parts).toHaveLength(5);
    for (const part of parts) {
      expect(part).toBeInstanceOf(InstancedMesh);
      expect((part as InstancedMesh).count).toBe(3);
    }
    await renderer.unmount();
  });

  it('fades a gone agent with materials of its own, beside the instanced others', async () => {
    const props = { snapshot: 1, inputs, scene };
    const staff = [1, 2, 3, 4].map((slot) =>
      agent(`ground-floor-desk-${slot}:1`, 3 + slot, -9.5, slot),
    );
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents entities={staff} {...props} />,
    );
    await renderer.advanceFrames(1, 16);
    const [ada, ...rest] = staff;
    await renderer.update(<LiveAgents entities={rest} departed={[ada as LiveEntity]} {...props} />);
    await renderer.advanceFrames(2, 16);
    const layer = renderer.scene.children[0]?.children ?? [];
    expect(layer.map(({ instance }) => instance.name)).toEqual(['Ada', 'instanced-agents']);
    const body = layer[0]?.children[0]?.instance as Mesh;
    expect((body.material as MeshStandardMaterial).transparent).toBe(true);
    await renderer.unmount();
  });
});

describe('the frames of a working agent', () => {
  afterEach(() => void vi.useRealTimers());

  it('loops at its own low rate with ambient frames, and never holds the view moving', async () => {
    const frame = { setMoving: vi.fn(), ambientFrame: vi.fn() };
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents
        entities={[agent('ground-floor-desk-1:1', 3.6, -9.53)]}
        snapshot={1}
        inputs={inputs}
        scene={scene}
        frame={frame}
      />,
    );
    vi.useFakeTimers();
    await renderer.advanceFrames(1, 16);
    expect(frame.ambientFrame).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000 / LOOP_FPS);
    expect(frame.ambientFrame).toHaveBeenCalledTimes(1);
    expect(frame.setMoving).not.toHaveBeenCalledWith('agents', true);
    vi.useRealTimers();
    await renderer.unmount();
  });

  it('walks at its own rate with ambient frames, and never holds the view moving', async () => {
    const frame = { setMoving: vi.fn(), ambientFrame: vi.fn() };
    const props = { snapshot: 1, inputs, scene, frame };
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents entities={[agent('ground-floor-desk-1:1', 3.6, -9.53)]} {...props} />,
    );
    vi.useFakeTimers();
    await renderer.advanceFrames(1, 16);
    await renderer.update(
      <LiveAgents entities={[agent('ground-floor-sofa-1:1', 4.74, -3.83)]} {...props} />,
    );
    await vi.advanceTimersByTimeAsync(1000);
    await renderer.update(
      <LiveAgents entities={[agent('ground-floor-desk-1:1', 3.6, -9.53)]} {...props} />,
    );
    frame.ambientFrame.mockClear();
    await renderer.advanceFrames(1, 16);
    const ada = () => renderer.scene.children[0]?.children[0]?.instance.position.toArray();
    expect(ada()).toEqual([4.74, 0, -3.83]);
    vi.advanceTimersByTime(1000 / WALK_FPS);
    expect(frame.ambientFrame).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    await renderer.advanceFrames(1, 16);
    expect(ada()).not.toEqual([4.74, 0, -3.83]);
    expect(frame.setMoving).not.toHaveBeenCalled();
    vi.useRealTimers();
    await renderer.unmount();
  });
});

describe('the draw calls of the figures', () => {
  const track = (n: number, fadeAt?: number): Track => ({
    entityId: `e-${n}`,
    name: `n-${n}`,
    spotId: 's',
    activity: 'code',
    rest: { x: 0, y: 0, z: 0, yaw: 0, levelId: 'ground-floor', posture: 'sit' },
    ...(fadeAt !== undefined && { leave: { fadeAt } }),
  });
  const draws = (tracks: Track[]) => figureDrawCalls(figureLayout(tracks));

  it('are five a figure up to two, and five for any number beyond', () => {
    expect(draws([])).toBe(0);
    expect(draws([track(1)])).toBe(5);
    expect(draws([track(1), track(2)])).toBe(10);
    expect(draws([1, 2, 3].map((n) => track(n)))).toBe(5);
    expect(draws([1, 2, 3, 4, 5, 6, 7, 8].map((n) => track(n)))).toBe(5);
    expect(draws([...[1, 2, 3].map((n) => track(n)), track(4, 0)])).toBe(10);
  });

  it("are one a person once Ada's model is there, fading or not, and never instanced", () => {
    const people = (tracks: Track[]) => figureLayout(tracks, true);
    expect(figureDrawCalls(people([]))).toBe(0);
    expect(figureDrawCalls(people([track(1)]))).toBe(1);
    const eight = people([1, 2, 3, 4, 5, 6, 7, 8].map((n) => track(n)));
    expect(eight.instanced).toEqual([]);
    expect(figureDrawCalls(eight)).toBe(8);
    expect(figureDrawCalls(people([track(1), track(2, 0)]))).toBe(2);
    expect(people([track(1)]).key).not.toBe(figureLayout([track(1)]).key);
  });
});

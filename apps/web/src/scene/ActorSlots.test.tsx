import { type HomeActor, LevelId } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorStore } from '../actors/store';
import type { ModelsOutcome } from '../models/model-layer';
import { ActorsHeld } from './ActorSlots';

const layer = vi.hoisted(() => ({ settle: (_outcome: ModelsOutcome) => {}, mounted: 0 }));

vi.mock('../models/model-layer', () => ({
  ActorModels: ({ onSettled }: { onSettled(outcome: ModelsOutcome): void }) => {
    layer.settle = onSettled;
    layer.mounted += 1;
    return null;
  },
  ActorRoster: () => null,
}));

const point = (x: number, z: number) => ({
  x: { value: x, source: 'mock' as const },
  z: { value: z, source: 'mock' as const },
});
const chili: HomeActor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: {
    levelId: LevelId.parse('souterrain'),
    at: point(2, -3),
    yaw: { value: 90, source: 'mock' },
    state: 'sit',
  },
};
const scene = { levels: [{ id: 'souterrain', index: 0, elevation: -2.6 }] };
const attribute = () => document.documentElement.getAttribute('data-app-models');

function frameSource() {
  const moving = new Set<string>();
  return {
    moving,
    device: 'desktop' as const,
    materialsChanged: vi.fn(),
    setMoving: (source: string, on: boolean) =>
      void (on ? moving.add(source) : moving.delete(source)),
  };
}

const mount = (frame: ReturnType<typeof frameSource>, actors: readonly HomeActor[] | undefined) =>
  ReactThreeTestRenderer.create(<ActorsHeld actors={actors} scene={scene} frame={frame} />);

afterEach(() => {
  layer.mounted = 0;
});

describe("the scene's slot for actors", () => {
  it('holds the view and says loading from the start, before the lazy layer is there', async () => {
    const frame = frameSource();
    const renderer = await mount(frame, [chili]);
    expect(attribute()).toBe('loading');
    expect(frame.moving.has('models')).toBe(true);
    expect(actorStore.shown()).toMatchObject([{ id: 'chili', x: 2, z: -3, yaw: Math.PI / 2 }]);

    await ReactThreeTestRenderer.act(async () => layer.settle('ready'));
    expect(attribute()).toBe('ready');
    expect(frame.moving.has('models')).toBe(false);

    await renderer.unmount();
    expect(attribute()).toBeNull();
    expect(actorStore.shown()).toEqual([]);
  });

  it('lets the view settle when the models failed', async () => {
    const frame = frameSource();
    const renderer = await mount(frame, [chili]);
    await ReactThreeTestRenderer.act(async () => layer.settle('failed'));
    expect(attribute()).toBe('failed');
    expect(frame.moving.size).toBe(0);
    await renderer.unmount();
  });

  it('keeps the outcome when the home is replaced by one with the same models', async () => {
    const frame = frameSource();
    const renderer = await mount(frame, [chili]);
    await ReactThreeTestRenderer.act(async () => layer.settle('failed'));
    await renderer.update(<ActorsHeld actors={[{ ...chili }]} scene={scene} frame={frame} />);
    expect(attribute()).toBe('failed');
    expect(frame.moving.size).toBe(0);
    expect(actorStore.shown()).toHaveLength(1);
    await renderer.unmount();
    expect(attribute()).toBeNull();
  });

  it('lets go of a picked pet when the viewer is left, so that none is listening on return', async () => {
    const renderer = await mount(frameSource(), [chili]);
    await ReactThreeTestRenderer.act(async () => actorStore.select('chili'));
    expect(actorStore.selected()).toBe('chili');
    await renderer.unmount();
    expect(actorStore.selected()).toBeUndefined();
    const again = await mount(frameSource(), [chili]);
    expect(actorStore.selected()).toBeUndefined();
    await again.unmount();
  });

  it('asks for nothing and holds nothing in a home without actors', async () => {
    const frame = frameSource();
    const renderer = await mount(frame, undefined);
    expect(attribute()).toBeNull();
    expect(frame.moving.size).toBe(0);
    expect(layer.mounted).toBe(0);
    await renderer.unmount();
  });
});

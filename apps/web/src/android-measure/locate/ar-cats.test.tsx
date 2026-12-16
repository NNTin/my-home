import { HomeActor } from '@my-home/shared';
import type { LiveEntity } from '@my-home/shared/live';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorStore } from '../../actors/store';
import { applyLiveMessage } from '../../live-feed/feed';
import { ArCats } from './ar-cats';

const drawn = vi.hoisted(() => ({ props: [] as { actors: { id: string }[]; labels?: boolean }[] }));

vi.mock('../../models/model-layer', () => ({
  ActorModels: (props: { actors: { id: string }[]; labels?: boolean }) => {
    drawn.props.push(props);
    return null;
  },
}));

const rest = {
  levelId: 'souterrain',
  at: { x: { value: 1, source: 'mock' as const }, z: { value: 1, source: 'mock' as const } },
  yaw: { value: 0, source: 'mock' as const },
  state: 'sit' as const,
};
const actors = [
  { id: 'chili', name: 'Chili', model: 'cat.chili', rest },
  { id: 'pepper', name: 'Pepper', model: 'cat.pepper', rest },
].map((actor) => HomeActor.parse(actor));
const levels = [{ id: 'souterrain', index: 0, elevation: 0 }];

const pet = (entityId: string, actorId?: string): LiveEntity => ({
  entityId,
  category: 'pet',
  source: 'camera-track',
  pose: { position: { x: 2, y: 0, z: 3 }, levelId: 'souterrain' },
  quality: { state: 'tracking' },
  updatedAt: '2026-12-16T11:00:00.000Z',
  ...(actorId !== undefined && { actorId }),
});

afterEach(() => {
  act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
  drawn.props = [];
});

describe('the cats in Locate', () => {
  it('draws only the known cats the feed sees, without labels, and nothing for another cat', async () => {
    const view = render(<ArCats homeId="home" actors={actors} levels={levels} />);
    expect(drawn.props).toEqual([]);
    expect(actorStore.actors()).toEqual([]);
    await act(async () => {
      applyLiveMessage({
        type: 'snapshot',
        entities: [pet('pet-00000001', 'pepper'), pet('pet-00000002'), pet('pet-00000003', 'tom')],
      });
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(drawn.props.length).toBeGreaterThan(0));
    const last = drawn.props.at(-1);
    expect(last?.actors.map(({ id }) => id)).toEqual(['pepper']);
    expect(last?.labels).toBe(false);
    expect(actorStore.actors().map(({ id }) => id)).toEqual(['pepper']);
    expect([...actorStore.seen().keys()]).toEqual(['pepper']);
    view.unmount();
    expect(actorStore.actors()).toEqual([]);
    expect(actorStore.seen().size).toBe(0);
  });
});

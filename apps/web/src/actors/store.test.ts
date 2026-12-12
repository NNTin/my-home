import { describe, expect, it, vi } from 'vitest';
import { createActorStore } from './store';
import { strollMs, type Actor } from './stroll';

const chili: Actor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: { levelId: 'souterrain', x: 1, z: 2, yaw: 0, state: 'sit' },
  stretch: { x: 1, z: 4 },
};
const still: Actor = { ...chili, id: 'pepper', name: 'Pepper', stretch: undefined };

describe('the actor store', () => {
  it('shows every actor at its resting place', () => {
    const store = createActorStore();
    store.setActors([chili, still]);
    expect(store.shown()).toMatchObject([
      {
        id: 'chili',
        name: 'Chili',
        levelId: 'souterrain',
        x: 1,
        z: 2,
        state: 'sit',
        moving: false,
      },
      { id: 'pepper', state: 'sit', moving: false },
    ]);
    expect(store.tick(0)).toBe(false);
  });

  it('starts a stroll at the first tick after it was asked, and ends it at rest', () => {
    const store = createActorStore();
    const told = vi.fn();
    store.setActors([chili]);
    store.subscribe(told);
    expect(store.ask('chili')).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    expect(store.waiting).toBe(true);
    expect(store.tick(10_000)).toBe(true);
    expect(store.waiting).toBe(false);
    expect(store.shown()[0]).toMatchObject({ state: 'walk', moving: true });
    expect(store.tick(10_000 + strollMs(chili) / 2)).toBe(true);
    expect(store.tick(10_000 + strollMs(chili))).toBe(false);
    expect(store.shown()[0]).toMatchObject({ x: 1, z: 2, state: 'sit', moving: false });
    expect(store.tick(10_000 + strollMs(chili) + 5000)).toBe(false);
  });

  it('refuses a second ask while one is wanted or walked, an unknown actor and one without a stretch', () => {
    const store = createActorStore();
    store.setActors([chili, still]);
    expect(store.ask('nobody')).toBe(false);
    expect(store.ask('pepper')).toBe(false);
    expect(store.ask('chili')).toBe(true);
    expect(store.ask('chili')).toBe(false);
    store.tick(0);
    expect(store.ask('chili')).toBe(false);
    store.tick(strollMs(chili));
    expect(store.ask('chili')).toBe(true);
  });

  it('keeps the same list while nothing changed, and tells nobody', () => {
    const store = createActorStore();
    const told = vi.fn();
    store.setActors([chili]);
    const before = store.shown();
    store.subscribe(told);
    store.tick(1);
    store.tick(2);
    expect(store.shown()).toBe(before);
    expect(told).not.toHaveBeenCalled();
  });

  it('forgets a stroll when the home changes', () => {
    const store = createActorStore();
    store.setActors([chili]);
    store.ask('chili');
    store.tick(0);
    store.setActors([]);
    expect(store.shown()).toEqual([]);
    expect(store.tick(100)).toBe(false);
    store.setActors([chili]);
    expect(store.tick(200)).toBe(false);
  });

  it('stops telling a listener that left', () => {
    const store = createActorStore();
    const told = vi.fn();
    const leave = store.subscribe(told);
    leave();
    store.setActors([chili]);
    expect(told).not.toHaveBeenCalled();
  });
});

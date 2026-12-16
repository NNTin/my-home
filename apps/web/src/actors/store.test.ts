import { describe, expect, it, vi } from 'vitest';
import type { Actor } from './actor';
import { createActorStore } from './store';

const chili: Actor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: { levelId: 'souterrain', x: 1, z: 2, yaw: 0, state: 'sit' },
};
const pepper: Actor = { ...chili, id: 'pepper', name: 'Pepper' };
const walking = {
  id: 'chili',
  levelId: 'souterrain',
  x: 1.5,
  z: 2,
  yaw: 1,
  state: 'walk',
  moving: true,
} as const;

describe('the actor store', () => {
  it('shows every actor at its resting place', () => {
    const store = createActorStore(() => true);
    store.setActors([chili, pepper]);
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
    expect(store.actors()).toEqual([chili, pepper]);
  });

  it('shows the poses it is given, tells its listeners, and keeps the list while nothing changed', () => {
    const store = createActorStore(() => true);
    const told = vi.fn();
    store.setActors([chili, pepper]);
    store.subscribe(told);
    store.show([walking]);
    expect(told).toHaveBeenCalledTimes(1);
    expect(store.shown()[0]).toMatchObject({ name: 'Chili', x: 1.5, state: 'walk', moving: true });
    const before = store.shown();
    store.show([walking, { ...walking, id: 'nobody' }]);
    expect(store.shown()).toBe(before);
    expect(store.shown()[1]).toBe(before[1]);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('keeps the commands until they are taken, for actors of the home only', () => {
    const store = createActorStore(() => true);
    store.setActors([chili]);
    expect(store.ask('nobody', { kind: 'trip' })).toBe(false);
    expect(store.ask('chili', { kind: 'trip' })).toBe(true);
    expect(store.ask('chili', { kind: 'goto', node: 4 })).toBe(true);
    expect(store.waiting).toBe(true);
    expect(store.takeCommands()).toEqual([
      { id: 'chili', command: { kind: 'trip' } },
      { id: 'chili', command: { kind: 'goto', node: 4 } },
    ]);
    expect(store.waiting).toBe(false);
    expect(store.takeCommands()).toEqual([]);
  });

  it('collapses consecutive touch samples without losing a release', () => {
    const store = createActorStore(() => false);
    store.setActors([chili]);
    for (const side of [0.2, 0.3, 0.4]) store.ask('chili', { kind: 'stroke', side });
    store.ask('chili', { kind: 'release' });
    store.ask('chili', { kind: 'stroke', side: 0.1 });
    expect(store.takeCommands().map(({ command }) => command)).toEqual([
      { kind: 'stroke', side: 0.4 },
      { kind: 'release' },
      { kind: 'stroke', side: 0.1 },
    ]);
  });

  it('selects one actor of the home at a time, and none when the home changes', () => {
    const store = createActorStore(() => true);
    const told = vi.fn();
    store.setActors([chili, pepper]);
    store.subscribe(told);
    store.select('chili');
    store.select('chili');
    expect(store.selected()).toBe('chili');
    expect(told).toHaveBeenCalledTimes(1);
    store.select('nobody');
    expect(store.selected()).toBeUndefined();
    store.select('pepper');
    store.ask('pepper', { kind: 'trip' });
    store.setActors([chili]);
    expect(store.selected()).toBeUndefined();
    expect(store.waiting).toBe(false);
  });

  it('wanders as the device wants at first, and remembers a change', () => {
    localStorage.removeItem('my-home.pets');
    const store = createActorStore(() => false);
    const told = vi.fn();
    store.subscribe(told);
    expect(store.wander()).toBe(false);
    store.setWander(false);
    expect(told).not.toHaveBeenCalled();
    store.setWander(true);
    expect(store.wander()).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem('my-home.pets') ?? 'null')).toEqual({
      v: 1,
      value: 'wander',
    });
    localStorage.removeItem('my-home.pets');
  });

  it('stops telling a listener that left', () => {
    const store = createActorStore(() => true);
    const told = vi.fn();
    store.subscribe(told)();
    store.setActors([chili]);
    expect(told).not.toHaveBeenCalled();
  });

  it('tells its listeners which cats are seen only when that changes', () => {
    const store = createActorStore(() => false);
    const told = vi.fn();
    store.subscribe(told);
    const at = { x: 1, y: 0, z: 2, levelId: 'souterrain', updatedAt: 'then', resting: false };
    store.see(new Map([['chili', at]]));
    store.see(new Map([['chili', { ...at }]]));
    expect(told).toHaveBeenCalledTimes(1);
    store.see(new Map([['chili', { ...at, resting: true }]]));
    store.see(new Map());
    expect(told).toHaveBeenCalledTimes(3);
    expect(store.seen().size).toBe(0);
  });
});

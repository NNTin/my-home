import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCATE_START_KEY,
  LOCATE_START_VERSION,
  clearLocateStart,
  loadLocateStart,
  locateStartLabel,
  saveLocateStart,
  loadWalkSession,
  saveWalkSession,
  WALK_SESSION_KEY,
  WALK_SESSION_MAX_AGE_MS,
  WALK_SESSION_VERSION,
} from './walkSession';

const figure = { x: 1, y: -1.2, z: 2, levelId: 'souterrain', yaw: 0.5, pitch: -0.1 };
const walk = { homeId: 'mock-home', view: 'first' as const, figure, mode: 'sensors' as const };

describe('walkSession', () => {
  afterEach(() => sessionStorage.clear());

  it('saves and loads the walk of this tab, with a photo on its way and a draft', () => {
    const pending = { figure, sensors: { source: 'manual' as const }, at: 5 };
    saveWalkSession({ ...walk, pending, draft: { note: 'n', tags: ['wall'] } });
    expect(loadWalkSession('mock-home')).toMatchObject({
      ...walk,
      pending,
      draft: { note: 'n', tags: ['wall'] },
    });
  });

  it('forgets the walk', () => {
    saveWalkSession(walk);
    saveWalkSession(undefined);
    expect(sessionStorage.getItem(WALK_SESSION_KEY)).toBeNull();
    expect(loadWalkSession('mock-home')).toBeUndefined();
  });

  it('ignores the walk of another home, an old walk and anything unreadable', () => {
    saveWalkSession(walk);
    expect(loadWalkSession('home')).toBeUndefined();
    expect(loadWalkSession('mock-home', Date.now() + WALK_SESSION_MAX_AGE_MS + 1)).toBeUndefined();
    const stored = (value: object) =>
      JSON.stringify({
        v: WALK_SESSION_VERSION,
        value: { ...walk, savedAt: Date.now(), ...value },
      });
    for (const value of [
      'not json',
      'null',
      stored({ view: 'sideways' }),
      stored({ mode: 'sideways' }),
      stored({ figure: { ...figure, x: 'one' } }),
      stored({ pending: { figure: null } }),
      stored({ draft: { note: 1, tags: [] } }),
      JSON.stringify({ v: WALK_SESSION_VERSION, value: { ...walk, figure } }),
    ]) {
      sessionStorage.setItem(WALK_SESSION_KEY, value);
      expect(loadWalkSession('mock-home')).toBeUndefined();
    }
  });

  it('drops a walk saved by an older version on purpose', () => {
    const old = { ...walk, view: 'third', figure, savedAt: Date.now() };
    for (const value of [
      { ...old, heading: true, tilt: false },
      { v: WALK_SESSION_VERSION - 1, value: old },
      { v: WALK_SESSION_VERSION + 1, value: old },
    ]) {
      sessionStorage.setItem(WALK_SESSION_KEY, JSON.stringify(value));
      expect(loadWalkSession('mock-home')).toBeUndefined();
    }
    sessionStorage.setItem(
      WALK_SESSION_KEY,
      JSON.stringify({ v: WALK_SESSION_VERSION, value: old }),
    );
    expect(loadWalkSession('mock-home')).toMatchObject({ view: 'third', mode: 'sensors' });
  });

  it('keeps the locate start after walk mode ends, until it is cleared or too old', () => {
    saveWalkSession(walk);
    saveLocateStart('mock-home', figure, 'Hallway · Souterrain');
    saveWalkSession(undefined);
    expect(loadWalkSession('mock-home')).toBeUndefined();
    expect(loadLocateStart()).toMatchObject({
      homeId: 'mock-home',
      figure,
      place: 'Hallway · Souterrain',
    });
    expect(locateStartLabel(loadLocateStart())).toBe('Walk start: Hallway · Souterrain, 0 min old');
    saveLocateStart('mock-home', figure);
    expect(loadLocateStart()).not.toHaveProperty('place');
    expect(locateStartLabel(undefined)).toContain('none');
    expect(loadLocateStart(Date.now() + WALK_SESSION_MAX_AGE_MS + 1)).toBeUndefined();
    clearLocateStart();
    expect(loadLocateStart()).toBeUndefined();
    const start = { homeId: 'h', figure, savedAt: Date.now() };
    sessionStorage.setItem(LOCATE_START_KEY, JSON.stringify(start));
    expect(loadLocateStart()).toBeUndefined();
    sessionStorage.setItem(
      LOCATE_START_KEY,
      JSON.stringify({ v: LOCATE_START_VERSION, value: { ...start, figure: { x: 'one' } } }),
    );
    expect(loadLocateStart()).toBeUndefined();
    sessionStorage.setItem(
      LOCATE_START_KEY,
      JSON.stringify({ v: LOCATE_START_VERSION, value: start }),
    );
    expect(loadLocateStart()).toMatchObject({ homeId: 'h' });
  });
});

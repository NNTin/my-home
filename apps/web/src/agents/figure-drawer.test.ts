import { Group, MeshLambertMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { modelRow } from '../models/assets';
import type { ModelInstance } from '../models/instance';
import { createFigureDrawer } from './figure-drawer';
import { FADE_MS, type Track } from './live-tracks';

const LEVELS = [
  { id: 'souterrain', index: 0, elevation: -2.5 },
  { id: 'ground-floor', index: 1, elevation: 0 },
  { id: 'first-floor', index: 2, elevation: 2.75 },
];

const track = (entityId: string, levelId: string, y: number): Track => ({
  entityId,
  name: entityId,
  spotId: `${entityId}-spot`,
  activity: 'wait',
  rest: { x: 0, y, z: -4, yaw: 0, levelId, posture: 'stand' },
});

function shownTags(nameLevel: string | undefined) {
  const drawer = createFigureDrawer();
  const tracks = [track('Ada', 'ground-floor', 0), track('Bo', 'first-floor', 2.75)];
  for (const { entityId } of tracks) drawer.tags.set(entityId, document.createElement('div'));
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 1, 4);
  camera.lookAt(0, 1, -4);
  camera.updateMatrixWorld();
  drawer.draw(tracks, 0, {
    view: { levels: LEVELS, maxLevelIndex: 2, hiddenLevels: [] },
    camera,
    size: { width: 400, height: 400 },
    nameLevel,
  });
  return tracks
    .filter(({ entityId }) => drawer.tags.get(entityId)?.style.visibility === 'visible')
    .map(({ entityId }) => entityId);
}

describe('the names over the figures', () => {
  it("names only the figures on the walker's level, as floors hide the others", () => {
    expect(shownTags('ground-floor')).toEqual(['Ada']);
    expect(shownTags('first-floor')).toEqual(['Bo']);
    expect(shownTags('souterrain')).toEqual([]);
  });

  it('names every shown figure when no walker gives a level', () => {
    expect(shownTags(undefined)).toEqual(['Ada', 'Bo']);
  });

  it("writes each figure's state on its name, for a check on staging to read", () => {
    const drawer = createFigureDrawer();
    const waiting = track('Ada', 'ground-floor', 0);
    const sitting: Track = {
      ...track('Bo', 'ground-floor', 0),
      rest: { ...waiting.rest, posture: 'sit' },
    };
    const leaving: Track = { ...track('Cy', 'ground-floor', 0), leave: {} };
    const tracks = [waiting, sitting, leaving];
    for (const { entityId } of tracks) drawer.tags.set(entityId, document.createElement('div'));
    drawer.draw(tracks, 0, {
      view: { levels: LEVELS, maxLevelIndex: 2, hiddenLevels: [] },
      camera: new PerspectiveCamera(),
      size: { width: 400, height: 400 },
    });
    expect(tracks.map(({ entityId }) => drawer.tags.get(entityId)?.dataset.state)).toEqual([
      'stand',
      'sit',
      'leave',
    ]);
  });
});

describe("Ada's clips in the drawer", () => {
  const view = { levels: LEVELS, maxLevelIndex: 2, hiddenLevels: [] };
  const at = { view, camera: new PerspectiveCamera(), size: { width: 400, height: 400 } };
  const row = modelRow('person.ada');
  if (!row) throw new Error('Missing Ada');

  function fakePerson() {
    const seeks: [string, number][] = [];
    const person = {
      root: new Group(),
      animated: false,
      playing: { pose: 'stand', clip: undefined },
      set() {},
      seek(clip: string, progress: number) {
        seeks.push([clip, progress]);
      },
      advance() {},
      dispose() {},
    } satisfies ModelInstance;
    return { person, seeks };
  }

  it('sits the person down once when a walk ends at a seat, then holds the seat', () => {
    const drawer = createFigureDrawer();
    const { person, seeks } = fakePerson();
    drawer.people.set('Ada', person);
    const walking: Track = {
      ...track('Ada', 'ground-floor', 0),
      walk: {
        legs: [
          {
            from: { x: 0, y: 0, z: 0, yaw: 0, levelId: 'ground-floor' },
            to: { x: 0, y: 0, z: -2, yaw: 0, levelId: 'ground-floor' },
            start: 0,
            length: 2,
          },
        ],
        length: 2,
        start: 0,
        to: { x: 0, y: 0, z: -2, yaw: 0, levelId: 'ground-floor', posture: 'sit' },
      },
    };
    const seated: Track = {
      ...track('Ada', 'ground-floor', 0),
      rest: { ...walking.rest, posture: 'sit' },
    };
    expect(drawer.draw([walking], 500, { ...at, clips: row.clips })).toEqual({
      looping: false,
      moving: true,
    });
    expect(drawer.draw([seated], 2000, { ...at, clips: row.clips }).moving).toBe(true);
    expect(drawer.draw([seated], 3400, { ...at, clips: row.clips })).toEqual({
      looping: false,
      moving: false,
    });
    expect(seeks.map(([clip]) => clip)).toEqual(['walk', 'sit-down', 'sit-idle']);
    expect(person.root.position.y).toBeCloseTo(0.46 - (row.clips['sit-idle']?.seatMetres ?? 0));
  });

  it('loops the typing of a person at a desk, and draws capsules for a track with no person', () => {
    const drawer = createFigureDrawer();
    const { person, seeks } = fakePerson();
    drawer.people.set('Ada', person);
    const typing: Track = {
      ...track('Ada', 'ground-floor', 0),
      activity: 'code',
      rest: { ...track('Ada', 'ground-floor', 0).rest, posture: 'sit' },
    };
    const other: Track = { ...typing, entityId: 'Bo' };
    expect(drawer.draw([typing, other], 0, { ...at, clips: row.clips }).looping).toBe(true);
    expect(seeks.map(([clip]) => clip)).toEqual(['type']);
  });

  it('fades the person’s own material while the person leaves', () => {
    const drawer = createFigureDrawer();
    const { person } = fakePerson();
    const material = new MeshLambertMaterial({ transparent: true });
    const leaving: Track = { ...track('Ada', 'ground-floor', 0), leave: { fadeAt: 0 } };
    drawer.people.set('Ada', person);
    drawer.personFades.set('Ada', material);
    drawer.groups.set('Ada', new Group());
    drawer.draw([leaving], FADE_MS / 2, { ...at, clips: row.clips });
    expect(material.opacity).toBeCloseTo(0.5);
  });
});

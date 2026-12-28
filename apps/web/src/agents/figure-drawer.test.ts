import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { createFigureDrawer } from './figure-drawer';
import type { Track } from './live-tracks';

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

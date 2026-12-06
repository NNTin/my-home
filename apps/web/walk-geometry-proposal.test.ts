import { expect, it } from 'vitest';
import { locateMap } from './src/android-measure/locate/map';
import { mockHome } from './src/test/fixtures';
import { arGeometryProposal, modelDigest } from './walk-geometry-proposal';

const map = locateMap(mockHome, 'souterrain', 0.1);
const scans = [1, 2].map((x) => ({
  sections: [{ marks: 3, rmsM: 0.03 }],
  views: [{ origin: { x, z: 0 }, points: [{ x, z: 2, height: 1 }] }],
}));

it('exports AR edits with the captured revision and stable ids for rooms, walls, doors and windows', () => {
  const change = {
    ...mockHome,
    rooms: mockHome.rooms.map((room) =>
      room.levelId === 'souterrain' ? { ...room, name: room.name + ' candidate' } : room,
    ),
    walls: mockHome.walls.map((wall) =>
      wall.levelId === 'souterrain'
        ? { ...wall, thickness: { ...wall.thickness, value: wall.thickness.value + 0.01 } }
        : wall,
    ),
    openings: mockHome.openings.map((opening) =>
      opening.wallId.startsWith('souterrain')
        ? { ...opening, width: { ...opening.width, value: opening.width.value - 0.01 } }
        : opening,
    ),
  };
  const proposal = arGeometryProposal({
    before: mockHome,
    candidate: change,
    scans,
    map,
    modelSha256: modelDigest(mockHome),
  });
  expect(proposal.source).toEqual({
    kind: 'ar',
    alignment: 'verified',
    evidence: ['2 independently anchored walks'],
  });
  expect(proposal.modelSha256).toBe(modelDigest(mockHome));
  expect(proposal.levelId).toBe('souterrain');
  expect(proposal.geometry.rooms?.map(({ id }) => id)).toEqual(
    mockHome.rooms.filter((room) => room.levelId === 'souterrain').map(({ id }) => id),
  );
  expect(proposal.geometry.walls?.length).toBeGreaterThan(0);
  expect(proposal.geometry.openings?.map(({ type }) => type)).toEqual(
    expect.arrayContaining(['door', 'window']),
  );
  expect(() =>
    arGeometryProposal({
      before: mockHome,
      candidate: change,
      scans: scans.slice(0, 1),
      map,
      modelSha256: modelDigest(mockHome),
    }),
  ).toThrow(/two separate walks/);
  expect(() =>
    arGeometryProposal({
      before: mockHome,
      candidate: change,
      scans,
      map,
      modelSha256: modelDigest(change),
    }),
  ).toThrow(/exact saved layout/);
});

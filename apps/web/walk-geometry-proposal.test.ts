import { LevelId, WallId } from '@my-home/shared';
import { ArLayoutImport, LayoutEditInput } from '@my-home/shared/layout';
import { expect, it } from 'vitest';
import { locateMap } from './src/android-measure/locate/map';
import type { GeometryRow, measureGeometry } from './src/android-measure/locate/walk-geometry';
import { mockHome } from './src/test/fixtures';
import {
  arLayoutProposal,
  modelDigest,
  operationsFromMeasurements,
} from './walk-geometry-proposal';

const map = locateMap(mockHome, 'souterrain', 0.1);

function row(key: string, offsets: number[], repeated = true): GeometryRow {
  return {
    key,
    kind: key.startsWith('jamb') ? 'jamb' : 'wall',
    repeated,
    evidence: offsets.map((offsetM, i) => ({
      walk: i + 1,
      offsetM,
      spreadM: 0.01,
      views: 4,
      spanM: 0.6,
      viewSide: '+',
    })),
  };
}

function measured(rows: GeometryRow[]): ReturnType<typeof measureGeometry> {
  return { rows: new Map(rows.map((entry) => [entry.key, entry])), surfaces: new Map() };
}

it('turns agreeing wall faces into a wall move and measured jambs into a door edit', () => {
  const door = mockHome.openings.find(({ id }) => id === 'souterrain-kitchen-door');
  if (!door) throw new Error('Expected the kitchen door');
  const { operations, leftOut } = operationsFromMeasurements(
    mockHome,
    map,
    measured([
      row('wall:souterrain-wall-hall-east:-1', [0.04, 0.05, 0.045]),
      row('wall:souterrain-wall-hall-east:1', [0.05, 0.04, 0.045]),
      row('jamb:souterrain-kitchen-door:start', [0.03, 0.04, 0.035]),
      row('jamb:souterrain-kitchen-door:end', [0.08, 0.09, 0.085]),
    ]),
  );
  expect(leftOut).toEqual([]);
  expect(
    LayoutEditInput.safeParse({
      baseRevision: 'saved',
      version: 0,
      levelId: LevelId.parse('souterrain'),
      operations,
      source: { kind: 'ar', alignment: 'verified' },
    }).success,
  ).toBe(true);
  expect(operations).toEqual([
    expect.objectContaining({
      kind: 'moveWall',
      wallId: WallId.parse('souterrain-wall-hall-east'),
      by: 0.045,
      source: 'measured',
    }),
    expect.objectContaining({
      kind: 'setOpening',
      openingId: door.id,
      offset: Math.round((door.offset.value + 0.035) * 1000) / 1000,
      width: Math.round((door.width.value + 0.05) * 1000) / 1000,
    }),
  ]);
});

it('leaves out what the evidence or the layout does not support, and says why', () => {
  const { operations, leftOut } = operationsFromMeasurements(
    mockHome,
    map,
    measured([
      row('wall:souterrain-wall-hall-west:-1', [0.05, 0.05]),
      row('wall:souterrain-wall-hall-west:1', [-0.05, -0.05]),
      row('wall:souterrain-wall-back:1', [0.06, 0.06]),
      row('wall:souterrain-wall-living-bedroom:1', [0.02, 0.2], false),
      row('jamb:souterrain-living-door:start', [0.04, 0.05]),
    ]),
  );
  expect(operations).toEqual([]);
  expect(leftOut).toEqual([
    expect.stringContaining(
      'souterrain-wall-back: measured 6.0 cm off, but exterior walls are fixed',
    ),
    expect.stringContaining('souterrain-wall-hall-west: its faces moved apart'),
    expect.stringContaining('souterrain-wall-living-bedroom: its faces did not agree'),
    expect.stringContaining('souterrain-living-door: both jambs were not measured'),
  ]);
});

it('refuses another layout revision and a single walk', () => {
  const scans = [1, 2].map((x) => ({
    sections: [{ marks: 3, rmsM: 0.03 }],
    views: [{ origin: { x, z: 0 }, points: [{ x, z: 2, height: 1 }] }],
  }));
  expect(() =>
    arLayoutProposal({ before: mockHome, scans, map, modelSha256: modelDigest(mockHome) }),
  ).toThrow(/no supported geometry changes/);
  expect(() =>
    arLayoutProposal({
      before: mockHome,
      scans: scans.slice(0, 1),
      map,
      modelSha256: modelDigest(mockHome),
    }),
  ).toThrow(/two separate walks/);
  expect(() =>
    arLayoutProposal({ before: mockHome, scans, map, modelSha256: 'a'.repeat(64) }),
  ).toThrow(/exact saved layout/);
  expect(
    ArLayoutImport.safeParse({
      homeId: mockHome.id,
      levelId: LevelId.parse('souterrain'),
      modelSha256: modelDigest(mockHome),
      operations: [
        { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-east'), by: 0.04 },
      ],
      source: { kind: 'ar', alignment: 'verified' },
    }).success,
  ).toBe(true);
});

it('moves a line of joined collinear walls once, whichever way its segments run', () => {
  const hallEast = mockHome.walls.find(({ id }) => id === 'souterrain-wall-hall-east');
  if (!hallEast) throw new Error('Expected the hall east wall');
  const joint = { x: hallEast.start.x, z: { value: 0, source: 'mock' as const } };
  const split = {
    ...mockHome,
    walls: [
      ...mockHome.walls.filter(({ id }) => id !== hallEast.id),
      { ...hallEast, id: WallId.parse('hall-east-north'), end: joint },
      { ...hallEast, id: WallId.parse('hall-east-south'), start: hallEast.end, end: joint },
    ],
    openings: mockHome.openings.filter(({ wallId }) => wallId !== hallEast.id),
  };
  const together = operationsFromMeasurements(
    split,
    map,
    measured([
      row('wall:hall-east-north:1', [0.04, 0.04, 0.04]),
      row('wall:hall-east-south:-1', [-0.04, -0.04, -0.04]),
    ]),
  );
  expect(together.leftOut).toEqual([]);
  expect(together.operations).toEqual([
    expect.objectContaining({
      kind: 'moveWall',
      wallId: WallId.parse('hall-east-north'),
      by: 0.04,
    }),
  ]);
  const apart = operationsFromMeasurements(
    split,
    map,
    measured([
      row('wall:hall-east-north:1', [0.04, 0.04, 0.04]),
      row('wall:hall-east-south:-1', [0.04, 0.04, 0.04]),
    ]),
  );
  expect(apart.operations).toEqual([]);
  expect(apart.leftOut).toEqual([
    expect.stringContaining('hall-east-north + hall-east-south: its faces moved apart'),
  ]);
});

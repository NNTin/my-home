import { createHash } from 'node:crypto';
import { HomeModel } from '@my-home/shared';
import { ArLayoutImport, resolveLayout, type LayoutOperation } from '@my-home/shared/layout';
import type { LocateMap } from './src/android-measure/locate/map';
import { median } from './src/android-measure/hands/stats';
import {
  doorWidth,
  measureGeometry,
  type GeometryRow,
} from './src/android-measure/locate/walk-geometry';
import type { AnchoredWalk } from './src/android-measure/locate/walk-geometry-anchors';

export const modelDigest = (model: HomeModel) =>
  createHash('sha256').update(JSON.stringify(model)).digest('hex');

const MIN_CHANGE_M = 0.02;
const FACES_AGREE_M = 0.03;
const mm = (metres: number) => Math.round(metres * 1000) / 1000;
const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`;

type Measurements = ReturnType<typeof measureGeometry>;
interface Found {
  operations: LayoutOperation[];
  leftOut: string[];
}

function evidenceNote(rows: readonly GeometryRow[]) {
  const walks = new Set(rows.flatMap(({ evidence }) => evidence.map(({ walk }) => walk)));
  const spread = Math.max(0, ...rows.flatMap(({ evidence }) => evidence.map((e) => e.spreadM)));
  return `${walks.size} anchored walks, spread up to ${cm(spread)}`;
}

function faceShift(row: GeometryRow | undefined) {
  if (!row?.repeated) return undefined;
  return median(row.evidence.map(({ offsetM }) => offsetM)) ?? undefined;
}

function wallMoves(before: HomeModel, levelId: string, measured: Measurements): Found {
  const found: Found = { operations: [], leftOut: [] };
  for (const wall of before.walls.filter((w) => w.levelId === levelId)) {
    const faces = [-1, 1].map((face) => measured.rows.get(`wall:${wall.id}:${face}`));
    const shifts = faces.map(faceShift).filter((shift) => shift !== undefined);
    if (!shifts.length) {
      if (faces.some(Boolean))
        found.leftOut.push(`Wall ${wall.id}: its faces did not agree across walks`);
      continue;
    }
    if (Math.max(...shifts) - Math.min(...shifts) > FACES_AGREE_M) {
      found.leftOut.push(
        `Wall ${wall.id}: its two faces moved apart (${shifts.map(cm).join(', ')}), a thickness question`,
      );
      continue;
    }
    const by = mm(shifts.reduce((sum, shift) => sum + shift, 0) / shifts.length);
    if (Math.abs(by) < MIN_CHANGE_M) continue;
    if (wall.kind === 'exterior') {
      found.leftOut.push(`Wall ${wall.id}: measured ${cm(by)} off, but exterior walls are fixed`);
      continue;
    }
    const rows = faces.filter((row): row is GeometryRow => row !== undefined);
    found.operations.push({
      kind: 'moveWall',
      wallId: wall.id,
      by,
      source: 'measured',
      note: `Wall face measured ${cm(by)} off: ${evidenceNote(rows)}`,
    });
  }
  return found;
}

function openingChanges(before: HomeModel, map: LocateMap, measured: Measurements): Found {
  const found: Found = { operations: [], leftOut: [] };
  for (const door of map.recovery?.doors ?? []) {
    const opening = before.openings.find(({ id }) => id === door.id);
    if (!opening) continue;
    const start = measured.rows.get(`jamb:${door.id}:start`);
    const width = doorWidth(measured, door).observedM;
    const movement = start?.repeated ? median(start.evidence.map(({ offsetM }) => offsetM)) : null;
    if (width === null || movement === null) {
      if (start)
        found.leftOut.push(`Opening ${door.id}: both jambs were not measured on the same walks`);
      continue;
    }
    if (Math.max(Math.abs(movement), Math.abs(width - opening.width.value)) < MIN_CHANGE_M)
      continue;
    const end = measured.rows.get(`jamb:${door.id}:end`);
    found.operations.push({
      kind: 'setOpening',
      openingId: opening.id,
      offset: mm(opening.offset.value + movement),
      width: mm(width),
      source: 'measured',
      note: `Jambs measured: ${evidenceNote([start, ...(end ? [end] : [])].filter((row) => row !== undefined))}`,
    });
  }
  return found;
}

export function operationsFromMeasurements(
  before: HomeModel,
  map: LocateMap,
  measured: Measurements,
): Found {
  const levelId = map.recovery?.levelId ?? '';
  const walls = wallMoves(before, levelId, measured);
  const openings = openingChanges(before, map, measured);
  const leftOut = [...walls.leftOut, ...openings.leftOut];
  const operations = [...walls.operations, ...openings.operations].filter((operation) => {
    const result = resolveLayout(before, [operation]);
    if (result.ok) return true;
    leftOut.push(`${result.issues[0]?.message ?? 'Refused'}: left out`);
    return false;
  });
  const together = resolveLayout(before, operations);
  if (!together.ok)
    throw new Error(
      `The measured changes do not fit together: ${together.issues.map(({ message }) => message).join('; ')}`,
    );
  return { operations, leftOut };
}

export function arLayoutProposal({
  before,
  scans,
  map,
  modelSha256,
}: {
  before: HomeModel;
  scans: readonly AnchoredWalk[];
  map: LocateMap;
  modelSha256: string | null;
}) {
  const levelId = map.recovery?.levelId;
  if (!levelId || !modelSha256 || modelDigest(before) !== modelSha256)
    throw new Error('Supply the exact saved layout used by the recordings as baseModel');
  const anchored = scans.filter(({ views }) => views.length > 0);
  if (anchored.length < 2)
    throw new Error('Use two separate walks with measured markers before exporting a proposal');
  const measured = measureGeometry({ map, walks: anchored.map(({ views }) => views) });
  const { operations, leftOut } = operationsFromMeasurements(before, map, measured);
  if (!operations.length)
    throw new Error(['There are no supported geometry changes to export', ...leftOut].join('\n- '));
  return ArLayoutImport.parse({
    homeId: before.id,
    levelId,
    modelSha256,
    operations,
    source: {
      kind: 'ar',
      alignment: 'verified',
      evidence: [`${anchored.length} independently anchored walks`],
    },
    ...(leftOut.length ? { leftOut } : {}),
  });
}

import { createHash } from 'node:crypto';
import { HomeModel } from '@my-home/shared';
import { ArGeometryImport, previewGeometry, type GeometryEdits } from '@my-home/shared/layout';
import type { LocateMap } from './src/android-measure/locate/map';
import { median } from './src/android-measure/hands/stats';
import { doorWidth, measureGeometry } from './src/android-measure/locate/walk-geometry';
import type { AnchoredWalk } from './src/android-measure/locate/walk-geometry-anchors';

export const modelDigest = (model: HomeModel) =>
  createHash('sha256').update(JSON.stringify(model)).digest('hex');

function changed<T extends { id: string }>(before: readonly T[], after: readonly T[]) {
  const values = new Map(before.map((item) => [item.id, JSON.stringify(item)]));
  const retained = new Set(after.map(({ id }) => id));
  if (before.some(({ id }) => !retained.has(id)))
    throw new Error('Review removed features separately before exporting this geometry proposal');
  return after.filter((item) => JSON.stringify(item) !== values.get(item.id));
}

function forFloor(model: HomeModel, level: string) {
  const walls = model.walls.filter(({ levelId }) => levelId === level);
  const hosts = new Set(walls.map(({ id }) => id));
  return {
    walls,
    rooms: model.rooms.filter(({ levelId }) => levelId === level),
    openings: model.openings.filter(({ wallId }) => hosts.has(wallId)),
  };
}

function candidateGeometry(before: HomeModel, after: HomeModel, level: string): GeometryEdits {
  if (before.id !== after.id)
    throw new Error('The candidate and saved layout are for different homes');
  const a = forFloor(before, level);
  const b = forFloor(after, level);
  return {
    walls: changed(a.walls, b.walls),
    rooms: changed(a.rooms, b.rooms),
    openings: changed(a.openings, b.openings),
  };
}

function measuredOpenings(before: HomeModel, map: LocateMap, scans: readonly AnchoredWalk[]) {
  const measurements = measureGeometry({ map, walks: scans.map(({ views }) => views) });
  return (map.recovery?.doors ?? []).flatMap((door) => {
    const opening = before.openings.find(({ id }) => id === door.id);
    const width = doorWidth(measurements, door).observedM;
    const offsets = measurements.rows.get(`jamb:${door.id}:start`)?.evidence ?? [];
    const movement = median(offsets.map(({ offsetM }) => offsetM));
    if (!opening || width === null || movement === null) return [];
    if (Math.max(Math.abs(movement), Math.abs(width - opening.width.value)) < 0.02) return [];
    const measure = (value: number) => ({
      value: Math.round(value * 1000) / 1000,
      source: 'measured' as const,
      note: 'Estimate from repeated anchored AR scans',
    });
    return [
      {
        ...opening,
        offset: measure(opening.offset.value + movement),
        width: measure(width),
      },
    ];
  });
}

export function arGeometryProposal({
  before,
  candidate,
  scans,
  map,
  modelSha256,
}: {
  before: HomeModel;
  candidate?: HomeModel | undefined;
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

  const geometry = candidate
    ? candidateGeometry(before, candidate, levelId)
    : { openings: measuredOpenings(before, map, anchored) };
  if (!Object.values(geometry).some((features) => features.length))
    throw new Error('There are no supported geometry changes to export');
  HomeModel.parse(previewGeometry(before, geometry));
  return ArGeometryImport.parse({
    homeId: before.id,
    levelId,
    modelSha256,
    geometry,
    source: {
      kind: 'ar',
      alignment: 'verified',
      evidence: [`${anchored.length} independently anchored walks`],
    },
  });
}

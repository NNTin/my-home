import {
  effectiveParams,
  formatCm,
  formatDegrees,
  formatPercent,
  isPlacedKind,
  modelUses,
  type ListedType,
  type HomeModel,
  type HomeSummary,
  type ParamValues,
  type Photo,
  type Placement,
  type PhotoRequest,
  type Use,
} from '@my-home/shared';
import { previewContext, ROOM_SIDE_TO_CAMERA } from '../catalog-page/preview';
import type { PieceContext } from '../catalog/types';
import { openRequests } from '../photos/requests';
import type { Problem } from '../problem/problem';

export interface HomeData {
  home: HomeSummary;
  model: HomeModel | undefined;
  uses: Use[];
  placements: Placement[];
  photos: Photo[];
  requests: PhotoRequest[];
  error?: Problem;
  notice?: Problem;
}

export interface UseRow {
  homeId: string;
  use: Use;
  orphan: boolean;
}

export interface LevelGroup {
  id: string;
  name: string;
  rows: UseRow[];
}

export interface HomeGroup {
  data: HomeData;
  levels: LevelGroup[];
  trash: Placement[];
}

export interface WhereUsed {
  count: number;
  attention: UseRow[];
  homes: HomeGroup[];
}

const OUTSIDE = { id: '', name: 'Outside the levels' };

export function whereUsed(type: ListedType, homes: HomeData[]): WhereUsed {
  let count = 0;
  const attention: UseRow[] = [];
  const groups = homes.map((data): HomeGroup => {
    const inModel = new Set(data.model ? modelUses(data.model).map((u) => u.id) : []);
    const levels = new Map<string, LevelGroup>();
    for (const level of data.model?.levels ?? [])
      levels.set(level.id, { id: level.id, name: level.name, rows: [] });
    for (const use of data.uses) {
      const orphan = use.source === 'git' && data.model !== undefined && !inModel.has(use.id);
      if (!orphan) count++;
      const row = { homeId: data.home.id, use, orphan };
      if (use.status === 'needs-attention') {
        attention.push(row);
        continue;
      }
      const key = use.levelId !== null && levels.has(use.levelId) ? use.levelId : OUTSIDE.id;
      if (!levels.has(key)) levels.set(key, { ...OUTSIDE, rows: [] });
      levels.get(key)!.rows.push(row);
    }
    const roomName = (row: UseRow) => {
      const id = row.use.roomIds[0];
      return data.model?.rooms.find((r) => r.id === id)?.name ?? '';
    };
    for (const level of levels.values()) {
      level.rows.sort(
        (a, b) => roomName(a).localeCompare(roomName(b)) || a.use.name.localeCompare(b.use.name),
      );
    }
    return {
      data,
      levels: [...levels.values()].filter((l) => l.rows.length > 0),
      trash: data.placements.filter((p) => p.typeId === type.id && p.trash !== null),
    };
  });
  return { count, attention, homes: groups };
}

export interface OverrideText {
  key: string;
  text: string;
  color?: string;
}

export function overrideSummary(type: ListedType, overrides: ParamValues): OverrideText[] {
  const { ignored } = effectiveParams(type, overrides);
  return Object.entries(type.params)
    .filter(([key]) => key in overrides && !ignored.includes(key))
    .map(([key, spec]) => {
      const value = overrides[key]!;
      const label = spec.label.toLowerCase();
      switch (spec.type) {
        case 'color':
          return { key, text: `${label} ${String(value)}`, color: String(value) };
        case 'length':
          return { key, text: `${label} ${formatCm(Number(value))}` };
        case 'count':
          return {
            key,
            text: `${value} ${spec.each ? (value === 1 ? spec.each.one : spec.each.other) : label}`,
          };
        case 'fraction':
        case 'factor':
          return { key, text: `${label} ${formatPercent(Number(value))}` };
        case 'angle':
          return { key, text: `${label} ${formatDegrees(Number(value))}` };
        case 'choice':
          return {
            key,
            text: `${label}: ${spec.options.find((o) => o.value === value)?.label ?? String(value)}`,
          };
        default:
          return { key, text: `${label} ${value}` };
      }
    });
}

export function contextOfUse(
  type: ListedType,
  values: ParamValues,
  model: HomeModel | undefined,
  useId: string,
): PieceContext {
  const preview = previewContext(type, values);
  if (isPlacedKind(type) || !model) return preview;
  const opening = model.openings.find((o) => o.id === useId);
  if (opening) {
    const wall = model.walls.find((w) => w.id === opening.wallId);
    return {
      width: opening.width.value,
      height: opening.height.value,
      wallDepth: wall?.thickness.value ?? preview.wallDepth,
      sill: opening.sill.value,
      outside: ROOM_SIDE_TO_CAMERA,
    };
  }
  for (const b of model.outbuildings ?? []) {
    const o = b.openings?.find((x) => x.id === useId);
    if (o) {
      return {
        width: o.width.value,
        height: o.height.value,
        wallDepth: b.wallThickness.value,
        sill: o.sill.value,
        outside: ROOM_SIDE_TO_CAMERA,
      };
    }
  }
  const roof = model.building.roof;
  const window = roof?.type === 'gable' ? roof.windows?.find((w) => w.id === useId) : undefined;
  if (window) {
    return { width: window.width.value, height: window.length.value, wallDepth: preview.wallDepth };
  }
  return preview;
}

export const photosOfUse = (photos: Photo[], useId: string) =>
  photos.filter((p) => p.subjects.some((s) => s.kind === 'use' && s.id === useId));

export function photosOfType(typeId: string, homes: HomeData[]): Photo[] {
  return homes.flatMap((data) => {
    const uses = new Set(data.uses.map((u) => u.id));
    return data.photos.filter((p) =>
      p.subjects.some(
        (s) => (s.kind === 'type' && s.id === typeId) || (s.kind === 'use' && uses.has(s.id)),
      ),
    );
  });
}

export const requestsOfUse = (requests: PhotoRequest[], useId: string) =>
  openRequests(requests).filter((r) => r.subject?.kind === 'use' && r.subject.id === useId);

export function hashedUseId(hash: string): string | undefined {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('use');
  return value === null || value === '' ? undefined : value;
}

export const hashOfUse = (useId: string) => `#use=${encodeURIComponent(useId)}`;

export const rowId = (homeId: string, useId: string) => `use-${homeId}-${useId}`;

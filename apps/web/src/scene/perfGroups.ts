import type { PerfGroup } from '@my-home/shared/perf-measure';
import type { Object3D } from 'three';
import type { DrawGroup } from '../builder/drawList';

export const PROBE_PROGRAM = 'perf-measure:probe';

export const probeProgram = (program: { name: string }) => program.name === PROBE_PROGRAM;

type Tag = { readonly perfGroup: PerfGroup };

export const PERF_GROUP = {
  shell: { perfGroup: 'shell' },
  furniture: { perfGroup: 'furniture' },
  openings: { perfGroup: 'openings' },
  outdoors: { perfGroup: 'outdoors' },
  models: { perfGroup: 'models' },
  tufts: { perfGroup: 'tufts' },
} as const satisfies Record<Exclude<PerfGroup, 'other'>, Tag>;

const OUTDOORS: ReadonlySet<DrawGroup['kind']> = new Set(['terrain', 'area', 'structure']);

export const shellGroup = (group: DrawGroup): Tag =>
  OUTDOORS.has(group.kind) ? PERF_GROUP.outdoors : PERF_GROUP.shell;

export const pieceGroup = (group: DrawGroup): Tag =>
  group.kind === 'structure' ? PERF_GROUP.outdoors : PERF_GROUP.openings;

export function perfGroupOf(object: Object3D): PerfGroup {
  for (let at: Object3D | null = object; at; at = at.parent) {
    const tag = (at.userData as Partial<Tag>).perfGroup;
    if (tag) return tag;
  }
  return 'other';
}

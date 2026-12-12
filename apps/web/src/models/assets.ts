import { MODEL_IDS, type ActorState, type ModelId } from '@my-home/shared';
import manifest from './assets/manifest.json';

export interface ModelRow {
  file: string;
  kind: string;
  name: string;
  bytes: number;
  poses: Readonly<Record<string, { triangles: number; size: number[] }>>;
  clips: Readonly<
    Record<string, { pose: string; loop: boolean; seconds: number; strideMetres?: number }>
  >;
  states: Readonly<Partial<Record<ActorState, { pose: string; clip?: string }>>>;
  collision: { radius: number; height: number };
}

const rows: Readonly<Record<string, ModelRow>> = manifest;

const files = import.meta.glob<string>('./assets/*.glb', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const modelRows = (): readonly [ModelId, ModelRow][] =>
  MODEL_IDS.flatMap((id) => (rows[id] ? [[id, rows[id]] as [ModelId, ModelRow]] : []));

export const modelRow = (id: ModelId): ModelRow | undefined => rows[id];

export const modelUrl = (id: ModelId): string | undefined => {
  const row = rows[id];
  return row ? files[`./assets/${row.file}`] : undefined;
};

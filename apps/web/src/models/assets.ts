import {
  MODEL_IDS,
  PERSON_MODEL_IDS,
  PIECE_MODEL_IDS,
  type ActorState,
  ModelId,
  type PersonModelId,
  type PieceModelId,
} from '@my-home/shared';
import manifest from './assets/manifest.json';

export interface ModelRow {
  file: string;
  base?: ModelId;
  kind: string;
  name: string;
  bytes: number;
  poses: Readonly<
    Record<
      string,
      { triangles: number; size: number[]; far?: { triangles: number; error: number } }
    >
  >;
  clips: Readonly<
    Record<
      string,
      {
        pose: string;
        loop: boolean;
        seconds: number;
        strideMetres?: number;
        seatMetres?: number;
        keyboardMetres?: number;
      }
    >
  >;
  states: Readonly<Partial<Record<ActorState, { pose: string; clip?: string }>>>;
  collision: { radius: number; height: number };
  nodes?: Readonly<Record<string, { parent?: string; pivot: number[] }>>;
  materials?: readonly string[];
  texture?: { width: number; height: number };
  provenance?: Provenance;
}

export interface Provenance {
  licence: string;
  sources?: readonly { name: string; version: string; url: string; licence: string }[];
}

export type ActorModelId = ModelId | PersonModelId;

export type AnyModelId = ActorModelId | PieceModelId;

export function resolveModel(id: ModelId) {
  const row = manifest[id];
  if (!('base' in row)) return row;
  const base = ModelId.parse(row.base);
  const rig = manifest[base];
  if ('base' in rig) throw new Error(`Expected a mesh for ${id}`);
  return { ...rig, ...row, base };
}

const rows: Readonly<Record<string, ModelRow>> = Object.fromEntries([
  ...MODEL_IDS.map((id): [string, ModelRow] => [id, resolveModel(id)]),
  ...PERSON_MODEL_IDS.map((id): [string, ModelRow] => [id, manifest[id]]),
  ...PIECE_MODEL_IDS.map((id): [string, ModelRow] => [id, manifest[id]]),
]);

const files = import.meta.glob<string>('./assets/*.{glb,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const modelRows = (): readonly [ModelId, ModelRow][] =>
  MODEL_IDS.flatMap((id) => (rows[id] ? [[id, rows[id]] as [ModelId, ModelRow]] : []));

export const modelRow = (id: AnyModelId): ModelRow | undefined => rows[id];

export const modelUrl = (id: AnyModelId): string | undefined => {
  const row = rows[id];
  return row ? files[`./assets/${row.file}`] : undefined;
};

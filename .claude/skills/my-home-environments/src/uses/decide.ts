import type { HistoryEntry, Placement, Use } from '@my-home/shared';
import { UsageError } from '../exit';

export const WRITES = [
  'place',
  'set',
  'move',
  'rename',
  'remove',
  'restore',
  'undo',
  'note-add',
  'note-edit',
  'note-delete',
] as const;

export const READS = ['whoami', 'types', 'list', 'history', 'notes'] as const;

export type UsesCommand = (typeof WRITES)[number] | (typeof READS)[number];

export function commandOf(name: string): UsesCommand {
  if ((WRITES as readonly string[]).includes(name) || (READS as readonly string[]).includes(name)) {
    return name as UsesCommand;
  }
  throw new UsageError(`unknown command '${name}'`);
}

export function refuseWrite(command: UsesCommand, allowWrite: boolean, env: string): void {
  if ((WRITES as readonly string[]).includes(command) && !allowWrite) {
    throw new UsageError(
      `${command} writes to the ${env} environment's real data: refused. Add --allow-write only for a change the owner asked for, never for a test`,
    );
  }
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

export function paramValue(value: string): string | number {
  return NUMBER.test(value) ? Number(value) : value;
}

export function params(pairs: readonly string[]): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at < 0) throw new UsageError(`--param takes k=v, not '${pair}'`);
    out[pair.slice(0, at)] = paramValue(pair.slice(at + 1));
  }
  return out;
}

export function position(at: string): { x: number; z: number } {
  const match = /^(-?[0-9.]+),(-?[0-9.]+)$/.exec(at);
  if (!match?.[1] || !match[2] || !NUMBER.test(match[1]) || !NUMBER.test(match[2])) {
    throw new UsageError(`--at takes X,Z in metres, not '${at}'`);
  }
  return { x: Number(match[1]), z: Number(match[2]) };
}

export function radians(degrees: string): number {
  if (!NUMBER.test(degrees)) throw new UsageError(`--rotation-deg takes degrees, not '${degrees}'`);
  return (Number(degrees) * Math.PI) / 180;
}

export function mounting(mount: string, elevationCm: string): Record<string, unknown> {
  if (mount && !['floor', 'wall', 'ceiling'].includes(mount)) {
    throw new UsageError('--mount takes floor, wall or ceiling');
  }
  if (elevationCm && !/^[0-9]+([.][0-9]+)?$/.test(elevationCm)) {
    throw new UsageError('--elevation-cm takes centimetres, e.g. 133');
  }
  return {
    ...(mount ? { mounting: mount } : {}),
    ...(elevationCm ? { elevation: Number(elevationCm) / 100 } : {}),
  };
}

export interface PlaceInput {
  readonly type: string;
  readonly level: string;
  readonly at: string;
  readonly rotationDeg: string;
  readonly mount: string;
  readonly elevationCm: string;
  readonly params: readonly string[];
  readonly name: string;
}

export function placeBody(input: PlaceInput): Record<string, unknown> {
  if (!input.type || !input.level) throw new UsageError('place needs --type and --level');
  return {
    typeId: input.type,
    levelId: input.level,
    position: position(input.at),
    rotationY: radians(input.rotationDeg || '0'),
    ...mounting(input.mount, input.elevationCm),
    params: params(input.params),
    ...(input.name ? { name: input.name } : {}),
  };
}

export interface SetPlan {
  readonly path: 'placements' | 'opening-overrides';
  readonly method: 'PATCH' | 'PUT';
  readonly body: { version: number; params: Record<string, unknown> };
}

export function setPlan(
  use: Use,
  add: Record<string, string | number>,
  clears: readonly string[],
): SetPlan {
  const next: Record<string, unknown> = { ...use.overrides, ...add };
  for (const key of clears) delete next[key];
  const body = { version: use.version, params: next };
  return use.source === 'db'
    ? { path: 'placements', method: 'PATCH', body }
    : { path: 'opening-overrides', method: 'PUT', body };
}

export interface MoveInput {
  readonly at: string;
  readonly rotationDeg: string;
  readonly mount: string;
  readonly elevationCm: string;
}

export function moveBody(current: Placement, input: MoveInput): Record<string, unknown> {
  return {
    version: current.version,
    ...(input.at ? { position: position(input.at) } : {}),
    ...(input.rotationDeg ? { rotationY: radians(input.rotationDeg) } : {}),
    ...mounting(input.mount, input.elevationCm),
  };
}

export function removedPlacements(placements: readonly Placement[]): Record<string, unknown>[] {
  return placements
    .filter((placement) => placement.trash !== null)
    .map((placement) => ({
      id: placement.id,
      typeId: placement.typeId,
      name: placement.name,
      source: 'db',
      levelId: placement.levelId,
      removedAt: placement.trash?.removedAt ?? null,
      purgeAt: placement.trash?.purgeAt ?? null,
      version: placement.version,
    }));
}

export function historyView(entries: readonly HistoryEntry[]): Record<string, unknown>[] {
  return entries.map((entry) => ({
    id: entry.id,
    at: entry.at,
    action: entry.action,
    actor: entry.actor,
    actorSource: entry.actorSource,
    actorName: entry.actorName,
    changes: entry.changes.map((change) => change.text),
    undoesId: entry.undoesId,
    undoneById: entry.undoneById,
    canUndo: entry.canUndo,
  }));
}

export interface NoteSubject {
  readonly kind: 'type' | 'use';
  readonly id: string;
}

export function noteSubject(id: string): NoteSubject {
  return { kind: id.includes('.') ? 'type' : 'use', id };
}

export function needsHome(command: UsesCommand, args: readonly string[]): boolean {
  if (['whoami', 'types', 'note-edit', 'note-delete'].includes(command)) return false;
  if (command === 'notes' || command === 'note-add') {
    return args.length > 0 && !args[0]?.includes('.');
  }
  return true;
}

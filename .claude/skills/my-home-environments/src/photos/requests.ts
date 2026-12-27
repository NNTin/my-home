import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { jsonOf } from '../client/json';
import { CheckError, UsageError } from '../exit';
import type { SubjectId } from './decide';

export const INSIDE_LEVEL = 'souterrain';

export interface RequestInput {
  readonly reason: string;
  readonly room: string;
  readonly level: string;
  readonly at: string;
  readonly yaw: number | null;
  readonly pitch: number | null;
  readonly subject: SubjectId | null;
}

export function headingToYaw(degrees: number): number {
  return (-degrees * Math.PI) / 180;
}

export function parseNumber(option: string, value: string): number {
  if (!/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value.trim())) {
    throw new UsageError(`${option} takes a number, not '${value}'`);
  }
  return Number(value);
}

export function checkTarget(input: RequestInput): void {
  if (!input.reason) throw new UsageError('create needs --reason');
  if (!input.room && !input.at && input.subject?.kind !== 'use') {
    throw new UsageError('create needs --room, --at X,Z, both or --subject use:<id>');
  }
  if (input.at && !/^-?[0-9.]+,-?[0-9.]+$/.test(input.at)) {
    throw new UsageError('--at must be X,Z in metres, e.g. 4.5,-6');
  }
}

export function refuseUpperRoom(room: string, levelOfRoom: string | null): void {
  if (levelOfRoom && levelOfRoom !== INSIDE_LEVEL) {
    throw new UsageError(
      `${room} is on ${levelOfRoom}: only the souterrain apartment is modelled inside from photos; the ground floor and the attic are designed digital spaces. Ask for the other floors' windows from the garden, the patio or the street: --at X,Z without --room`,
    );
  }
}

export function requestBody(input: RequestInput): Record<string, unknown> {
  const [x, z] = input.at ? input.at.split(',').map(Number) : [];
  return {
    reason: input.reason,
    requester: 'agent',
    ...(input.room ? { roomId: input.room } : {}),
    ...(input.level ? { levelId: input.level } : {}),
    ...(input.at ? { position: { x, z } } : {}),
    ...(input.yaw !== null ? { yaw: input.yaw } : {}),
    ...(input.pitch !== null ? { pitch: input.pitch } : {}),
    ...(input.subject ? { subject: input.subject } : {}),
  };
}

const Rooms = z.object({ rooms: z.array(z.object({ id: z.string(), levelId: z.string() })) });

export const HOME_MODEL = new URL('../../../../../data/homes/home.json', import.meta.url);

export async function levelOfRoom(room: string, model: URL = HOME_MODEL): Promise<string | null> {
  const parsed = jsonOf(Rooms, await readFile(model, 'utf8'));
  if (!parsed) throw new CheckError(`${model.pathname} does not list its rooms`);
  return parsed.rooms.find((candidate) => candidate.id === room)?.levelId ?? null;
}

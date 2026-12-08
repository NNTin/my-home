import { z } from 'zod';
import { Id } from './home-model';
import { CreatePlacementBody, UpdatePlacementBody } from './userdata';

export const PlacementEdit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), id: Id, body: CreatePlacementBody }),
  z.strictObject({ kind: z.literal('update'), id: Id, body: UpdatePlacementBody }),
  z.strictObject({ kind: z.literal('remove'), id: Id, version: z.number().int().positive() }),
]);
export type PlacementEdit = z.infer<typeof PlacementEdit>;

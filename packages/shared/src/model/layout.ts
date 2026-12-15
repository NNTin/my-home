import { z } from 'zod';
import { Id, PlacementId } from './home-model';
import { CreatePlacementBody, UpdatePlacementBody } from './userdata';

export const PlacementEdit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), id: Id, body: CreatePlacementBody }),
  z.strictObject({ kind: z.literal('update'), id: PlacementId, body: UpdatePlacementBody }),
  z.strictObject({
    kind: z.literal('remove'),
    id: PlacementId,
    version: z.number().int().positive(),
  }),
]);
export type PlacementEdit = z.infer<typeof PlacementEdit>;

import { z } from 'zod';
import { Id, LevelId, RoomId } from './dimensions';
import { Name } from './finish-use';

export const Entrance = z
  .strictObject({
    id: Id,
    name: Name,
    roomId: RoomId,
    viaId: Id,
    description: z.string().max(2000).optional(),
  })
  .meta({ id: 'Entrance' });
export type Entrance = z.infer<typeof Entrance>;

export const ApartmentKind = z.enum(['digital']).meta({
  id: 'ApartmentKind',
  description:
    'A designed digital space: rooms invented on purpose, not a real flat. Leave it out for a real one.',
});
export type ApartmentKind = z.infer<typeof ApartmentKind>;

export const Apartment = z.strictObject({
  id: Id,
  name: Name,
  kind: ApartmentKind.optional(),
  levelIds: z.array(LevelId).min(1),
  description: z.string().max(2000).optional(),
  entrances: z.array(Entrance).optional(),
});
export type Apartment = z.infer<typeof Apartment>;

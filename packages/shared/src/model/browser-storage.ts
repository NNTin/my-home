import { z } from 'zod';
import { PhotoPose, PhotoSensors } from './photo-pose';

export const versioned = <V extends number, T extends z.ZodType>(v: V, value: T) =>
  z.object({ v: z.literal(v), value });

export const WalkFigure = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  levelId: z.string().exactOptional(),
});

export const WALK_SESSION_VERSION = 2;

export const StoredWalkSession = versioned(
  WALK_SESSION_VERSION,
  z.object({
    homeId: z.string(),
    view: z.enum(['first', 'third']),
    figure: WalkFigure,
    mode: z.enum(['manual', 'sensors']),
    pending: z
      .object({ figure: WalkFigure, sensors: PhotoSensors, at: z.number() })
      .exactOptional(),
    draft: z.object({ note: z.string(), tags: z.array(z.string()) }).exactOptional(),
    savedAt: z.number(),
  }),
);

export const LOCATE_START_VERSION = 2;

export const StoredLocateStart = versioned(
  LOCATE_START_VERSION,
  z.object({
    homeId: z.string(),
    figure: WalkFigure,
    place: z.string().min(1).exactOptional(),
    savedAt: z.number(),
  }),
);

export const MINIMAP_VERSION = 1;

const MinimapSettings = z.object({
  orientation: z.enum(['heading', 'north']),
  photos: z.boolean(),
});
export type MinimapSettings = z.infer<typeof MinimapSettings>;

const CurrentMinimap = versioned(MINIMAP_VERSION, MinimapSettings);

export const StoredMinimap = z.union([
  CurrentMinimap,
  z
    .object({ orientation: z.string().exactOptional(), photos: z.boolean().exactOptional() })
    .transform(({ orientation, photos }): z.infer<typeof CurrentMinimap> => ({
      v: MINIMAP_VERSION,
      value: { orientation: orientation === 'north' ? 'north' : 'heading', photos: !!photos },
    })),
]);

export const WALK_REQUESTS_VERSION = 1;

export const StoredWalkRequests = versioned(WALK_REQUESTS_VERSION, z.boolean());

export const PETS_VERSION = 1;

export const PetsWanted = z.enum(['wander', 'rest']);
export type PetsWanted = z.infer<typeof PetsWanted>;

export const StoredPets = versioned(PETS_VERSION, PetsWanted);

export const KEY_BINDINGS_VERSION = 1;

export const StoredKeyBindings = z.object({
  v: z.literal(KEY_BINDINGS_VERSION),
  bindings: z.record(z.string(), z.unknown()),
});

export const KeySlots = z.array(z.string().nullable());

export const CATEGORIES_VERSION = 1;

const CategoryChoice = z.object({
  furniture: z.boolean(),
  animals: z.boolean(),
  people: z.boolean(),
  other: z.boolean(),
});
type CategoryChoice = z.infer<typeof CategoryChoice>;

export function storedCategories(defaults: CategoryChoice) {
  const current = versioned(CATEGORIES_VERSION, CategoryChoice);
  const pick = (kept: Record<string, unknown>, category: keyof CategoryChoice) => {
    const value = kept[category];
    return typeof value === 'boolean' ? value : defaults[category];
  };
  return z.union([
    current,
    z.record(z.string(), z.unknown()).transform((kept): z.infer<typeof current> => ({
      v: CATEGORIES_VERSION,
      value: {
        furniture: pick(kept, 'furniture'),
        animals: pick(kept, 'animals'),
        people: pick(kept, 'people'),
        other: pick(kept, 'other'),
      },
    })),
  ]);
}

export const PhotoViewpoint = z.object({
  pose: PhotoPose,
  roll: z.number(),
  fovH: z.number(),
  aspect: z.number(),
});

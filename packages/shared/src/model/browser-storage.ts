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

export const CAMERA_INSET_VERSION = 1;

export const StoredCameraInset = versioned(CAMERA_INSET_VERSION, z.boolean());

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

export const GRAPHICS_VERSION = 1;

export const QUALITIES = ['fast', 'auto', 'beautiful'] as const;
export const Quality = z.enum(QUALITIES);
export type Quality = z.infer<typeof Quality>;

export const PRESETS = ['performance', 'balanced', 'high', 'cinematic', 'interior'] as const;
export const Preset = z.enum(PRESETS);
export type Preset = z.infer<typeof Preset>;

export const BACKDROPS = ['sky', 'studio-light', 'studio-dark'] as const;
export const TONE_MAPPINGS = ['neutral', 'agx', 'aces'] as const;
export const CONTRASTS = ['off', 'low', 'medium', 'high'] as const;
export const REFLECTIONS = ['box', 'room', 'studio'] as const;
export const INDIRECT_LIGHTS = ['room', 'studio'] as const;
export const LAMP_LIGHTS = ['dynamic', 'baked'] as const;
export const NIGHT_AMBIENTS = ['readable', 'subtle', 'off'] as const;
export const EXPOSURE_STOPS = { min: -2, max: 2 } as const;
export const WHITE_BALANCE_KELVIN = { min: 4000, neutral: 6500, max: 12000 } as const;

export const GraphicsChoice = z.object({
  preset: Preset,
  quality: Quality,
  gpu: z.enum(['auto', 'performance', 'battery']),
  pixelRatio: z.enum(['1', '1.5', '2', 'screen']),
  antialiasing: z.enum(['supersampled', 'best', 'fxaa', 'off']),
  renderScale: z.literal([0.5, 0.75, 1]),
  stepDown: z.boolean(),
  dynamicLighting: z.boolean(),
  lamps: z.literal([0, 2, 6, 12]),
  environmentLight: z.boolean(),
  reflections: z.enum(REFLECTIONS),
  indirectLight: z.enum(INDIRECT_LIGHTS),
  lampLight: z.enum(LAMP_LIGHTS),
  nightAmbient: z.enum(NIGHT_AMBIENTS),
  ambientOcclusion: z.enum(['ultra', 'high', 'low', 'off']),
  sun: z.enum(['live', 'fixed']),
  sunMinute: z.int().min(0).max(1439),
  shadows: z.boolean(),
  sunShadowMap: z.literal([1024, 2048, 4096]),
  softShadows: z.boolean(),
  contactHardening: z.boolean(),
  shadowLamps: z.int().min(0).max(4),
  tufts: z.boolean(),
  bloom: z.boolean(),
  surfaceNoise: z.boolean(),
  effects: z.boolean(),
  motion: z.enum(['system', 'calm']),
  backdrop: z.enum(BACKDROPS),
  toneMapping: z.enum(TONE_MAPPINGS),
  exposure: z.number().min(EXPOSURE_STOPS.min).max(EXPOSURE_STOPS.max),
  whiteBalance: z.int().min(WHITE_BALANCE_KELVIN.min).max(WHITE_BALANCE_KELVIN.max),
  contrast: z.enum(CONTRASTS),
  dither: z.boolean(),
  renderSamples: z.literal([64, 128, 256, 512, 1024]),
  renderBounces: z.int().min(2).max(12),
  denoiser: z.enum(['small', 'default', 'off']),
  renderWidth: z.literal([1280, 1920, 2560]),
  handDelegate: z.enum(['GPU', 'CPU']),
  diagnostics: z.boolean(),
  diagnosticsFrames: z.boolean(),
});
export type GraphicsChoice = z.infer<typeof GraphicsChoice>;
export type GraphicsOption = keyof GraphicsChoice;
export const GRAPHICS_OPTIONS = Object.keys(GraphicsChoice.shape) as GraphicsOption[];

export type GraphicsChosen = { [K in GraphicsOption]?: GraphicsChoice[K] };

function choiceOf(kept: Record<string, unknown>): GraphicsChosen {
  const chosen: GraphicsChosen = {};
  for (const option of GRAPHICS_OPTIONS) {
    const parsed = GraphicsChoice.shape[option].safeParse(kept[option]);
    if (parsed.success) Object.assign(chosen, { [option]: parsed.data });
  }
  return chosen;
}

export const StoredGraphics = z.object({
  v: z.literal(GRAPHICS_VERSION),
  value: z.record(z.string(), z.unknown()).transform(choiceOf),
});
export type StoredGraphics = z.output<typeof StoredGraphics>;

import { z } from 'zod';
import { SPOT_ACTIVITIES, SPOT_POSTURES } from '../catalog/spot-kinds';
import { Bearing, LevelId, Point } from './dimensions';

export const MODEL_IDS = ['cat.chili', 'cat.pepper'] as const;
export const ModelId = z.enum(MODEL_IDS);
export type ModelId = z.infer<typeof ModelId>;

export const MODEL_NAMES: Record<ModelId, string> = {
  'cat.chili': 'Chili',
  'cat.pepper': 'Pepper',
};

export const PERSON_MODEL_IDS = ['person.ada'] as const;
export const PersonModelId = z.enum(PERSON_MODEL_IDS);
export type PersonModelId = z.infer<typeof PersonModelId>;

export const ACTOR_STATES = ['idle', 'walk', 'run', 'jump-up', 'jump-down', 'sit', 'lie'] as const;
export type ActorState = (typeof ACTOR_STATES)[number];

export const REST_STATES = ['sit', 'lie'] as const satisfies readonly ActorState[];
export type RestState = (typeof REST_STATES)[number];

export const ActorId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/)
  .max(64);
export type ActorId = z.infer<typeof ActorId>;

export const ActorRest = z.strictObject({
  levelId: LevelId,
  at: Point,
  yaw: Bearing,
  state: z.enum(REST_STATES),
});
export type ActorRest = z.infer<typeof ActorRest>;

export const HomeActor = z.strictObject({
  id: ActorId,
  name: z.string().trim().min(1).max(80),
  model: ModelId,
  rest: ActorRest,
});
export type HomeActor = z.infer<typeof HomeActor>;

export const SPOT_CAPACITY_MAX = 12;

export const HomeSpotId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/)
  .max(64);

export const SpotId = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*(:[1-9][0-9]{0,2})?$/)
  .max(68);
export type SpotId = z.infer<typeof SpotId>;

export const HomeSpot = z
  .strictObject({
    id: HomeSpotId,
    levelId: LevelId,
    at: Point,
    yaw: Bearing,
    posture: z.enum(SPOT_POSTURES),
    activity: z.enum(SPOT_ACTIVITIES),
    capacity: z.number().int().min(1).max(SPOT_CAPACITY_MAX).optional(),
  })
  .meta({ id: 'HomeSpot', description: 'An activity spot with no piece to derive it from.' });
export type HomeSpot = z.infer<typeof HomeSpot>;

export const HomeAgent = z
  .strictObject({
    id: ActorId,
    name: z.string().trim().min(1).max(80),
    spot: SpotId,
  })
  .meta({ id: 'HomeAgent', description: 'An agent of the HQ, placed at an activity spot.' });
export type HomeAgent = z.infer<typeof HomeAgent>;

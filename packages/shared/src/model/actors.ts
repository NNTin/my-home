import { z } from 'zod';
import { Bearing, LevelId, Point } from './dimensions';

export const MODEL_IDS = ['cat.chili', 'cat.pepper'] as const;
export const ModelId = z.enum(MODEL_IDS);
export type ModelId = z.infer<typeof ModelId>;

export const MODEL_NAMES: Record<ModelId, string> = {
  'cat.chili': 'Chili',
  'cat.pepper': 'Pepper',
};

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

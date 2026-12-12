import type { ActorState, HomeActor, ModelId, RestState } from '@my-home/shared';

export interface Actor {
  id: string;
  name: string;
  model: ModelId;
  rest: { levelId: string; x: number; z: number; yaw: number; state: RestState };
}

export const actorOf = ({ id, name, model, rest }: HomeActor): Actor => ({
  id,
  name,
  model,
  rest: {
    levelId: rest.levelId,
    x: rest.at.x.value,
    z: rest.at.z.value,
    yaw: (rest.yaw.value * Math.PI) / 180,
    state: rest.state,
  },
});

export interface ShownActor {
  id: string;
  name: string;
  model: ModelId;
  levelId: string | undefined;
  x: number;
  z: number;
  yaw: number;
  state: ActorState;
  moving: boolean;
}

export const atRest = ({ id, name, model, rest }: Actor): ShownActor => ({
  id,
  name,
  model,
  levelId: rest.levelId,
  x: rest.x,
  z: rest.z,
  yaw: rest.yaw,
  state: rest.state,
  moving: false,
});

import type { ActorState, HomeActor, ModelId, RestState } from '@my-home/shared';

export const WALK_SPEED = 0.7;
export const TURN_SPEED = 3;
export const TURN_STEP_SPEED = 0.25;
export const IDLE_THERE_MS = 3000;
export const IDLE_HOME_MS = 2000;

const FULL_TURN = Math.PI * 2;

export interface Actor {
  id: string;
  name: string;
  model: ModelId;
  rest: { levelId: string; x: number; z: number; yaw: number; state: RestState };
  stretch?: { x: number; z: number } | undefined;
}

export const actorOf = ({ id, name, model, rest, stretch }: HomeActor): Actor => ({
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
  ...(stretch && { stretch: { x: stretch.x.value, z: stretch.z.value } }),
});

export interface ActorPose {
  x: number;
  z: number;
  yaw: number;
  state: ActorState;
  speed: number;
  moving: boolean;
}

export const yawTowards = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function turnBetween(from: number, to: number): number {
  const turn = (((to - from) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return turn > Math.PI ? turn - FULL_TURN : turn;
}

export function restPose({ rest }: Pick<Actor, 'rest'>): ActorPose {
  return { x: rest.x, z: rest.z, yaw: rest.yaw, state: rest.state, speed: 0, moving: false };
}

interface Leg {
  ms: number;
  at(share: number): Omit<ActorPose, 'moving'>;
}

function legs({ rest, stretch }: Pick<Actor, 'rest' | 'stretch'>): Leg[] {
  if (!stretch) return [];
  const [dx, dz] = [stretch.x - rest.x, stretch.z - rest.z];
  const distance = Math.hypot(dx, dz);
  if (distance < 1e-6) return [];
  const out = yawTowards(dx, dz);
  const back = yawTowards(-dx, -dz);
  const turn = (x: number, z: number, from: number, to: number): Leg => {
    const angle = turnBetween(from, to);
    return {
      ms: (Math.abs(angle) / TURN_SPEED) * 1000,
      at: (share) => ({ x, z, yaw: from + angle * share, state: 'walk', speed: TURN_STEP_SPEED }),
    };
  };
  const walk = (
    from: readonly [number, number],
    to: readonly [number, number],
    yaw: number,
  ): Leg => ({
    ms: (distance / WALK_SPEED) * 1000,
    at: (share) => ({
      x: from[0] + (to[0] - from[0]) * share,
      z: from[1] + (to[1] - from[1]) * share,
      yaw,
      state: 'walk',
      speed: WALK_SPEED,
    }),
  });
  const idle = (x: number, z: number, yaw: number, ms: number): Leg => ({
    ms,
    at: () => ({ x, z, yaw, state: 'idle', speed: 0 }),
  });
  const home = [rest.x, rest.z] as const;
  const there = [stretch.x, stretch.z] as const;
  return [
    turn(rest.x, rest.z, rest.yaw, out),
    walk(home, there, out),
    idle(stretch.x, stretch.z, out, IDLE_THERE_MS),
    turn(stretch.x, stretch.z, out, back),
    walk(there, home, back),
    turn(rest.x, rest.z, back, rest.yaw),
    idle(rest.x, rest.z, rest.yaw, IDLE_HOME_MS),
  ];
}

export const strollMs = (actor: Pick<Actor, 'rest' | 'stretch'>) =>
  legs(actor).reduce((sum, leg) => sum + leg.ms, 0);

export function strollAt(actor: Pick<Actor, 'rest' | 'stretch'>, elapsedMs: number): ActorPose {
  let left = Math.max(0, elapsedMs);
  for (const leg of legs(actor)) {
    if (left < leg.ms) return { ...leg.at(leg.ms ? left / leg.ms : 1), moving: true };
    left -= leg.ms;
  }
  return restPose(actor);
}

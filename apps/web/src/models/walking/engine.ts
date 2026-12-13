import type { ActorState } from '@my-home/shared';
import type { Actor } from '../../actors/actor';
import type { ActorCommand } from '../../actors/store';
import { Behaviour, type RestClip, type Touch } from './posture';
export { IDLE_MS, PAUSE_MS } from './posture';
import { nearestNode, type Nav } from './nav';
import { findPath, straighten } from './path';

export const WALK_SPEED = 0.7;
export const TURN_SPEED = 5;
const ACCELERATION = 4;
export const JUMP_SECONDS = 0.8;
export const JUMP_ARC = 0.12;
export const JUMP_LIFT = 0.3;
export const KEEP_APART = 0.3;
export const WAIT_MS = 2000;
export const REPLANS = 3;
const PLAN_APART = KEEP_APART + 0.15;
const STEP_MS = 20;
const CATCH_UP_MS = 2000;
export const MAX_TRIP = 8;
const FACING = 0.12;
const TRIES = 40;
const MIN_TRIP = 1;
const FULL_TURN = Math.PI * 2;

export interface Spot {
  x: number;
  y: number;
  z: number;
  levelId: string | undefined;
}

export interface Posed extends Spot {
  id: string;
  yaw: number;
  state: ActorState;
  speed: number;
  distance: number;
  progress: number;
  moving: boolean;
  clip?: RestClip;
  reaction: Pick<Touch, 'ear' | 'lean' | 'side'>;
}

export type Command = ActorCommand;

interface Leg {
  from: Spot;
  to: Spot;
  node: number;
  jump: boolean;
}

interface Walker {
  actor: Actor;
  at: Spot;
  node: number | undefined;
  yaw: number;
  behaviour: Behaviour;
  legs: Leg[];
  done: number;
  goal: Spot | undefined;
  pending: Spot | undefined;
  waited: number;
  replans: number;
  state: ActorState;
  speed: number;
  distance: number;
}

export interface EngineOptions {
  rng(): number;
  floorOf(levelId: string): number;
}

export const yawTowards = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function turnBetween(from: number, to: number): number {
  const turn = (((to - from) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return turn > Math.PI ? turn - FULL_TURN : turn;
}

const spotOf = (nav: Nav, index: number): Spot | undefined => {
  const node = nav.nodes[index];
  return node && { x: node.x, y: node.y, z: node.z, levelId: node.levelId };
};

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y);

export function createEngine({ rng, floorOf }: EngineOptions) {
  let nav: Nav | undefined;
  let walkers: Walker[] = [];
  let last: number | undefined;
  let wander = false;

  const others = (me: Walker) => walkers.filter((other) => other !== me);
  const taken = (me: Walker) => (index: number) => {
    const spot = nav && spotOf(nav, index);
    return !!spot && others(me).some((other) => apart(other.at, spot) < PLAN_APART);
  };

  function place(walker: Walker) {
    if (!nav) return;
    walker.node = nearestNode(nav, [walker.at.x, walker.at.z], walker.at.y);
  }

  function plan(walker: Walker, goal: number): boolean {
    if (!nav || walker.node === undefined) return false;
    const hops = findPath(nav, walker.node, goal, taken(walker));
    if (!hops || hops.length < 2) return false;
    const legs: Leg[] = [];
    let from = walker.at;
    for (const hop of straighten(nav, hops).slice(1)) {
      const to = spotOf(nav, hop.node);
      if (!to) return false;
      legs.push({ from, to, node: hop.node, jump: hop.jump });
      from = to;
    }
    walker.behaviour.leave();
    Object.assign(walker, { legs, done: 0, goal: from, waited: 0 });
    return true;
  }

  function replan(walker: Walker, target: Spot | undefined) {
    if (!nav || !target) return false;
    const goal = nearestNode(
      nav,
      [target.x, target.z],
      target.y,
      0.08,
      (i) => nav?.nodes[i]?.levelId === target.levelId,
    );
    return goal !== undefined && plan(walker, goal);
  }

  function trip(walker: Walker): boolean {
    if (!nav || nav.nodes.length === 0) return false;
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const goal = Math.floor(rng() * nav.nodes.length);
      const spot = spotOf(nav, goal);
      const far = spot ? apart(spot, walker.at) : 0;
      if (far >= MIN_TRIP && far <= MAX_TRIP && plan(walker, goal)) return true;
    }
    return false;
  }

  function arrive(walker: Walker, now: number) {
    Object.assign(walker, {
      pending: undefined,
      goal: undefined,
      legs: [],
      distance: 0,
      done: 0,
      state: 'idle',
      speed: 0,
    });
    walker.behaviour.arrive(now);
  }

  function jump(walker: Walker, leg: Leg, seconds: number) {
    walker.done += seconds / JUMP_SECONDS;
    const t = Math.min(1, Math.max(0, (walker.done - 0.2) / 0.6));
    const mix = (a: number, b: number) => a + (b - a) * t;
    walker.at = {
      x: mix(leg.from.x, leg.to.x),
      z: mix(leg.from.z, leg.to.z),
      y:
        mix(leg.from.y, leg.to.y) +
        4 * (JUMP_ARC + JUMP_LIFT * Math.abs(leg.to.y - leg.from.y)) * t * (1 - t),
      levelId: leg.to.levelId,
    };
    walker.state = leg.to.y > leg.from.y ? 'jump-up' : 'jump-down';
    walker.speed = 0;
    return walker.done >= 1;
  }

  function stride(walker: Walker, leg: Leg, seconds: number) {
    const length = Math.hypot(leg.to.x - leg.from.x, leg.to.z - leg.from.z) || 1e-6;
    const braking = walker.legs.length === 1 || walker.legs[1]?.jump;
    const remaining = (1 - walker.done) * length;
    const limit = braking ? Math.sqrt(2 * ACCELERATION * remaining) : WALK_SPEED;
    const speed = Math.min(WALK_SPEED, walker.speed + ACCELERATION * seconds, limit);
    const t = Math.min(1, walker.done + (speed * seconds) / length);
    const next: Spot = {
      x: leg.from.x + (leg.to.x - leg.from.x) * t,
      z: leg.from.z + (leg.to.z - leg.from.z) * t,
      y: leg.from.y + (leg.to.y - leg.from.y) * t,
      levelId: t < 0.5 ? leg.from.levelId : leg.to.levelId,
    };
    const ahead = others(walker).some(
      (other) =>
        apart(other.at, next) < KEEP_APART && apart(other.at, next) < apart(other.at, walker.at),
    );
    if (ahead) {
      walker.waited += seconds * 1000;
      Object.assign(walker, { state: 'idle', speed: 0 });
      return false;
    }
    walker.distance += (t - walker.done) * length;
    Object.assign(walker, { at: next, done: t, speed, state: 'walk', waited: 0 });
    return t >= 1;
  }

  function go(walker: Walker, seconds: number, now: number) {
    const leg = walker.legs[0];
    if (!leg) return arrive(walker, now);
    const turn = turnBetween(walker.yaw, yawTowards(leg.to.x - leg.from.x, leg.to.z - leg.from.z));
    const turned = Math.sign(turn) * Math.min(Math.abs(turn), TURN_SPEED * seconds);
    walker.yaw += turned;
    if (Math.abs(turn - turned) > FACING) {
      walker.state = 'walk';
      walker.speed = 0;
      return;
    }
    const reached = leg.jump ? jump(walker, leg, seconds) : stride(walker, leg, seconds);
    if (reached) {
      walker.at = leg.to;
      walker.node = leg.node;
      walker.legs = walker.legs.slice(1);
      walker.done = 0;
      if (leg.jump) {
        walker.state = 'idle';
        if (walker.pending) {
          const target = walker.pending;
          walker.pending = undefined;
          place(walker);
          if (!replan(walker, target)) arrive(walker, now);
          return;
        }
      }
      if (walker.legs.length === 0) arrive(walker, now);
    } else if (walker.waited > WAIT_MS && walker.goal !== undefined) {
      place(walker);
      walker.replans += 1;
      if (walker.replans > REPLANS || !replan(walker, walker.goal)) arrive(walker, now);
    }
  }

  function canReachForward(walker: Walker) {
    if (!nav) return false;
    const x = walker.at.x - 0.26 * Math.sin(walker.yaw);
    const z = walker.at.z - 0.26 * Math.cos(walker.yaw);
    const surface = nav.nodes[walker.node ?? -1];
    return (
      surface?.kind === 'floor' &&
      nearestNode(nav, [x, z], walker.at.y, 0.08, (i) => nav?.nodes[i]?.kind === 'floor') !==
        undefined &&
      others(walker).every((other) => apart(other.at, { ...walker.at, x, z }) > KEEP_APART)
    );
  }

  function step(walker: Walker, seconds: number, now: number, canWander: boolean) {
    const next = walker.behaviour.step(now, seconds, walker.legs.length > 0, canWander, () =>
      canReachForward(walker),
    );
    if (next === 'travel' || next === 'stood') go(walker, next === 'stood' ? 0 : seconds, now);
    if (next === 'trip') {
      walker.replans = 0;
      if (!trip(walker)) walker.behaviour.retry(now);
    }
  }

  function order(id: string, command: Command): boolean {
    const walker = walkers.find((candidate) => candidate.actor.id === id);
    if (!walker) return false;
    if (command.kind !== 'goto' && command.kind !== 'trip') {
      return walker.legs.length === 0 && walker.behaviour.pet(command);
    }
    if (walker.state === 'jump-up' || walker.state === 'jump-down') {
      if (command.kind !== 'goto' || !nav) return false;
      const target = spotOf(nav, command.node);
      if (!target) return false;
      walker.pending = target;
      return true;
    }
    if (walker.legs.length) place(walker);
    walker.replans = 0;
    return command.kind === 'trip' ? trip(walker) : plan(walker, command.node);
  }

  const busy = (walker: Walker) => walker.behaviour.moving || walker.legs.length > 0;

  const posed = (walker: Walker): Posed => ({
    id: walker.actor.id,
    ...walker.at,
    yaw: walker.yaw,
    speed: walker.speed,
    distance: walker.distance,
    state: walker.state,
    progress:
      walker.state === 'jump-up' || walker.state === 'jump-down' ? Math.min(1, walker.done) : 0,
    ...walker.behaviour.sample(),
    moving: busy(walker),
  });

  return {
    setActors(actors: readonly Actor[]) {
      walkers = actors.map((actor) => {
        const known = walkers.find((walker) => walker.actor.id === actor.id);
        if (known) return { ...known, actor };
        const { rest } = actor;
        const walker: Walker = {
          actor,
          at: { x: rest.x, z: rest.z, y: floorOf(rest.levelId), levelId: rest.levelId },
          node: undefined,
          yaw: rest.yaw,
          behaviour: new Behaviour(actor, rng),
          legs: [],
          done: 0,
          pending: undefined,
          goal: undefined,
          waited: 0,
          replans: 0,
          state: rest.state,
          speed: 0,
          distance: 0,
        };
        place(walker);
        return walker;
      });
    },
    setNav(next: Nav) {
      nav = next;
      for (const walker of walkers) {
        const jumping = walker.state === 'jump-up' || walker.state === 'jump-down';
        if (jumping) {
          walker.pending ??= walker.goal;
          continue;
        }
        place(walker);
        if (walker.legs.length > 0 && !replan(walker, walker.goal)) arrive(walker, last ?? 0);
      }
    },
    setWander(on: boolean) {
      wander = on;
    },
    order,
    tick(now: number, orders: readonly { id: string; command: Command }[] = []): Posed[] {
      const asleep = !walkers.some(busy);
      let left = last === undefined || asleep ? 0 : Math.min(CATCH_UP_MS, now - last);
      last = now;
      do {
        const ms = Math.min(STEP_MS, left);
        left -= ms;
        for (const walker of walkers) {
          const canWander = wander && !orders.some(({ id }) => id === walker.actor.id);
          step(walker, ms / 1000, now - left, canWander);
        }
      } while (left > 0);
      for (const { id, command } of orders) order(id, command);
      return walkers.map(posed);
    },
    wakeAt(): number | undefined {
      const times = walkers.flatMap((walker) => {
        const { wakeAt } = walker.behaviour;
        if (!wander || busy(walker) || wakeAt === undefined) return [];
        return [wakeAt];
      });
      return times.length ? Math.min(...times) : undefined;
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;

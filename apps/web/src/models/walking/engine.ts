import type { ActorState, RestState } from '@my-home/shared';
import type { Actor } from '../../actors/actor';
import { nearestNode, type Nav } from './nav';
import { findPath, straighten } from './path';

export const WALK_SPEED = 0.7;
export const TURN_SPEED = 5;
const ACCELERATION = 4;
const RISE_SECONDS = 0.42;
const SETTLE_SECONDS = 0.6;
export const JUMP_SECONDS = 0.8;
export const JUMP_ARC = 0.12;
export const JUMP_LIFT = 0.3;
export const IDLE_MS = 2000;
export const PAUSE_MS: readonly [number, number] = [20_000, 80_000];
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
}

export type Command = { kind: 'trip' } | { kind: 'goto'; node: number };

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
  rest: RestState;
  mode: 'rest' | 'go' | 'idle';
  legs: Leg[];
  done: number;
  goal: number | undefined;
  wakeAt: number | undefined;
  until: number;
  waited: number;
  replans: number;
  state: ActorState;
  speed: number;
  distance: number;
  rested: number;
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
  const pause = () => PAUSE_MS[0] + rng() * (PAUSE_MS[1] - PAUSE_MS[0]);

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
    Object.assign(walker, { legs, done: 0, goal, mode: 'go', waited: 0, wakeAt: undefined });
    return true;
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
      mode: 'idle',
      legs: [],
      until: now + IDLE_MS,
      rested: 0,
      distance: 0,
      done: 0,
      state: 'idle',
      speed: 0,
    });
    walker.rest = rng() < 0.5 ? 'sit' : 'lie';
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
    if (walker.rested > 0) {
      walker.rested = Math.max(0, walker.rested - seconds / RISE_SECONDS);
      return;
    }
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
      if (leg.jump) walker.state = 'idle';
      if (walker.legs.length === 0) arrive(walker, now);
    } else if (walker.waited > WAIT_MS && walker.goal !== undefined) {
      place(walker);
      walker.replans += 1;
      if (walker.replans > REPLANS || !plan(walker, walker.goal)) arrive(walker, now);
    }
  }

  function step(walker: Walker, seconds: number, now: number) {
    if (walker.mode === 'go') return go(walker, seconds, now);
    if (walker.mode === 'idle' && now >= walker.until) {
      walker.state = walker.rest;
      walker.rested = Math.min(1, (now - walker.until) / (SETTLE_SECONDS * 1000));
      if (walker.rested === 1) Object.assign(walker, { mode: 'rest', wakeAt: now + pause() });
    }
    if (walker.mode === 'rest') {
      walker.wakeAt ??= now + pause();
      if (wander && now >= walker.wakeAt) {
        walker.replans = 0;
        if (!trip(walker)) walker.wakeAt = now + pause();
      }
    }
  }

  function order(id: string, command: Command): boolean {
    const walker = walkers.find((candidate) => candidate.actor.id === id);
    if (!walker || walker.state === 'jump-up' || walker.state === 'jump-down') return false;
    if (walker.mode === 'go') place(walker);
    walker.replans = 0;
    return command.kind === 'trip' ? trip(walker) : plan(walker, command.node);
  }

  const posed = (walker: Walker): Posed => ({
    id: walker.actor.id,
    ...walker.at,
    yaw: walker.yaw,
    state: walker.state,
    speed: walker.speed,
    distance: walker.distance,
    progress:
      walker.state === 'jump-up' || walker.state === 'jump-down'
        ? Math.min(1, walker.done)
        : walker.rested,
    moving: walker.mode !== 'rest',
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
          rest: rest.state,
          mode: 'rest',
          legs: [],
          done: 0,
          goal: undefined,
          wakeAt: undefined,
          until: 0,
          waited: 0,
          replans: 0,
          state: rest.state,
          speed: 0,
          distance: 0,
          rested: 1,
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
          walker.at = walker.legs[0]?.to ?? walker.at;
          walker.state = 'idle';
        }
        place(walker);
        if (walker.mode === 'go' && (walker.goal === undefined || !plan(walker, walker.goal)))
          arrive(walker, last ?? 0);
      }
    },
    setWander(on: boolean) {
      wander = on;
    },
    order,
    tick(now: number, orders: readonly { id: string; command: Command }[] = []): Posed[] {
      const asleep = walkers.every((walker) => walker.mode === 'rest');
      let left = last === undefined || asleep ? 0 : Math.min(CATCH_UP_MS, now - last);
      last = now;
      do {
        const ms = Math.min(STEP_MS, left);
        left -= ms;
        for (const walker of walkers) step(walker, ms / 1000, now - left);
      } while (left > 0);
      for (const { id, command } of orders) order(id, command);
      return walkers.map(posed);
    },
    wakeAt(): number | undefined {
      const times = walkers.flatMap((walker) => {
        if (walker.mode === 'idle') return [walker.until];
        return walker.mode === 'rest' && wander && walker.wakeAt !== undefined
          ? [walker.wakeAt]
          : [];
      });
      return times.length ? Math.min(...times) : undefined;
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;

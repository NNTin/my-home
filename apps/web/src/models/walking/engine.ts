import type { Actor } from '../../actors/actor';
import { Behaviour } from './posture';
export { IDLE_MS, PAUSE_MS } from './posture';
import { CAT, nearestNode, type Nav } from './nav';
import { findPath, straighten } from './path';
import {
  apart,
  legLength,
  paceFor,
  RUN_SPEED,
  spotOf,
  turnBetween,
  WALK_SPEED,
  yawTowards,
  type Command,
  type Leg,
  type Pace,
  type Posed,
  type Spot,
  type Walker,
} from './walker';

export const FOLLOW_REACH = 0.5;
export const SNAP_HEIGHT = 0.2;
const FOLLOW_STILL = 0.1;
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

export interface EngineOptions {
  rng(): number;
  floorOf(levelId: string): number;
}

export function createEngine({ rng, floorOf }: EngineOptions) {
  let nav: Nav | undefined;
  let walkers: Walker[] = [];
  let last: number | undefined;
  let wander = false;
  const follows = new Map<string, Spot | undefined>();

  const others = (me: Walker) => walkers.filter((other) => other !== me);
  const taken = (me: Walker) => (index: number) => {
    const spot = nav && spotOf(nav, index);
    return !!spot && others(me).some((other) => apart(other.at, spot) < PLAN_APART);
  };

  function place(walker: Walker) {
    if (!nav) return;
    walker.node = nearestNode(nav, [walker.at.x, walker.at.z], walker.at.y);
  }

  function route(walker: Walker, goal: number): Leg[] | undefined {
    if (!nav || walker.node === undefined) return undefined;
    const hops = findPath(nav, walker.node, goal, walker.live ? undefined : taken(walker));
    if (!hops || hops.length < 2) return undefined;
    const legs: Leg[] = [];
    let from = walker.at;
    for (const hop of straighten(nav, hops).slice(1)) {
      const to = spotOf(nav, hop.node);
      if (!to) return undefined;
      legs.push({ from, to, node: hop.node, jump: hop.jump });
      from = to;
    }
    return legs;
  }

  function setOff(walker: Walker, legs: Leg[], pace: Pace) {
    walker.behaviour.leave();
    const goal = legs[legs.length - 1]?.to;
    Object.assign(walker, { legs, done: 0, goal, waited: 0, pace });
  }

  function plan(walker: Walker, goal: number): boolean {
    const legs = route(walker, goal);
    if (!legs) return false;
    setOff(walker, legs, 'walk');
    return true;
  }

  function surface(target: Spot): { goal: number | undefined; spot: Spot } {
    if (!nav) return { goal: undefined, spot: target };
    const { nodes } = nav;
    const goal = nearestNode(nav, [target.x, target.z], target.y, FOLLOW_REACH, (i) => {
      const node = nodes[i];
      return (
        !!node &&
        (target.levelId === undefined || node.levelId === target.levelId) &&
        Math.abs(node.y - target.y) <= SNAP_HEIGHT
      );
    });
    const node = goal === undefined ? undefined : nodes[goal];
    return { goal, spot: node ? { ...target, y: node.y } : target };
  }

  function follow(walker: Walker, target: Spot) {
    const { goal, spot } = surface(target);
    if (walker.legs.length) place(walker);
    const legs = (goal !== undefined && route(walker, goal)) || [];
    const last = legs[legs.length - 1]?.to ?? walker.at;
    if (apart(last, spot) > 1e-3) {
      const jump = Math.abs(spot.y - last.y) > (nav?.options ?? CAT).step;
      legs.push({ from: last, to: spot, node: undefined, jump });
    }
    const metres = legs.reduce((sum, leg) => sum + legLength(leg), 0);
    setOff(walker, legs, paceFor(metres));
  }

  function snap(walker: Walker, target: Spot, now: number) {
    const travelling = walker.legs.length > 0 || (walker.state !== 'sit' && walker.state !== 'lie');
    Object.assign(walker, { at: target, legs: [], done: 0, pending: undefined, goal: undefined });
    place(walker);
    if (travelling) arrive(walker, now);
  }

  function track(walker: Walker, seen: Spot | undefined, now: number) {
    if (!seen) {
      walker.live = false;
      return;
    }
    const target = surface(seen).spot;
    if (!walker.live) {
      walker.live = true;
      walker.behaviour.leave();
      return snap(walker, target, now);
    }
    if (apart(walker.goal ?? walker.at, target) < FOLLOW_STILL) return;
    if (walker.state === 'jump-up' || walker.state === 'jump-down') {
      walker.pending = target;
      return;
    }
    follow(walker, target);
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

  function stroll(walker: Walker): boolean {
    const field = nav;
    if (!field) return false;
    const near = field.nodes
      .map((node, index) => ({ index, node, spot: spotOf(field, index) }))
      .flatMap(({ index, node, spot }) => {
        const far = spot ? apart(spot, walker.at) : 0;
        const level = node.kind === 'floor' && spot !== undefined && spot.y === walker.at.y;
        return far >= MIN_TRIP && far <= MAX_TRIP ? [{ index, far, level }] : [];
      })
      .sort((a, b) => Number(b.level) - Number(a.level) || a.far - b.far || a.index - b.index);
    return near.slice(0, TRIES).some(({ index }) => plan(walker, index));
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
      pace: 'walk',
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
    const top = walker.pace === 'run' ? RUN_SPEED : WALK_SPEED;
    const limit = braking ? Math.sqrt(2 * ACCELERATION * remaining) : top;
    const speed = Math.min(top, walker.speed + ACCELERATION * seconds, limit);
    const t = Math.min(1, walker.done + (speed * seconds) / length);
    const next: Spot = {
      x: leg.from.x + (leg.to.x - leg.from.x) * t,
      z: leg.from.z + (leg.to.z - leg.from.z) * t,
      y: leg.from.y + (leg.to.y - leg.from.y) * t,
      levelId: t < 0.5 ? leg.from.levelId : leg.to.levelId,
    };
    const ahead =
      !walker.live &&
      others(walker).some(
        (other) =>
          apart(other.at, next) < KEEP_APART && apart(other.at, next) < apart(other.at, walker.at),
      );
    if (ahead) {
      walker.waited += seconds * 1000;
      Object.assign(walker, { state: 'idle', speed: 0 });
      return false;
    }
    walker.distance += (t - walker.done) * length;
    Object.assign(walker, { at: next, done: t, speed, state: walker.pace, waited: 0 });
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
      if (leg.node === undefined) place(walker);
      else walker.node = leg.node;
      walker.legs = walker.legs.slice(1);
      walker.done = 0;
      if (leg.jump) {
        walker.state = 'idle';
        if (walker.pending) {
          const target = walker.pending;
          walker.pending = undefined;
          place(walker);
          if (walker.live) follow(walker, target);
          else if (!replan(walker, target)) arrive(walker, now);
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
    if (walker.live) return false;
    if (walker.state === 'jump-up' || walker.state === 'jump-down') {
      if (command.kind !== 'goto' || !nav) return false;
      const target = spotOf(nav, command.node);
      if (!target) return false;
      walker.pending = target;
      return true;
    }
    if (walker.legs.length) place(walker);
    walker.replans = 0;
    if (command.kind === 'goto') return plan(walker, command.node);
    return command.short ? stroll(walker) : trip(walker);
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
          live: false,
          pace: 'walk',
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
        if (walker.legs.length === 0) continue;
        if (walker.live && walker.goal) follow(walker, walker.goal);
        else if (!replan(walker, walker.goal)) arrive(walker, last ?? 0);
      }
    },
    setWander(on: boolean) {
      wander = on;
    },
    follow(id: string, target: Spot | undefined) {
      follows.set(id, target);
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
          const canWander =
            wander && !walker.live && !orders.some(({ id }) => id === walker.actor.id);
          step(walker, ms / 1000, now - left, canWander);
        }
      } while (left > 0);
      for (const [id, target] of follows) {
        const walker = walkers.find((candidate) => candidate.actor.id === id);
        if (walker) track(walker, target, now);
      }
      follows.clear();
      for (const { id, command } of orders) order(id, command);
      return walkers.map(posed);
    },
    wakeAt(): number | undefined {
      const times = walkers.flatMap((walker) => {
        const { wakeAt } = walker.behaviour;
        if (!wander || walker.live || busy(walker) || wakeAt === undefined) return [];
        return [wakeAt];
      });
      return times.length ? Math.min(...times) : undefined;
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;

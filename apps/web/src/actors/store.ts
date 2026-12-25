import { atRest, type Actor, type ShownActor } from './actor';
import { storeWander, wanderWanted } from './settings';

export type ActorCommand =
  | { kind: 'trip'; short?: true }
  | { kind: 'goto'; node: number }
  | { kind: 'pet' }
  | { kind: 'stroke'; side: number }
  | { kind: 'release' };

export interface Seen {
  x: number;
  y: number;
  z: number;
  levelId: string | undefined;
  updatedAt: string;
  resting: boolean;
}

export type ActorPose = Pick<ShownActor, 'id' | 'levelId' | 'x' | 'z' | 'yaw' | 'state' | 'moving'>;

const same = (a: ShownActor, b: ActorPose) =>
  a.x === b.x &&
  a.z === b.z &&
  a.yaw === b.yaw &&
  a.state === b.state &&
  a.moving === b.moving &&
  a.levelId === b.levelId;

export function createActorStore(wanderAtFirst: () => boolean = wanderWanted) {
  let actors: readonly Actor[] = [];
  let shown: readonly ShownActor[] = [];
  let commands: { id: string; command: ActorCommand }[] = [];
  let selected: string | undefined;
  let wander: boolean | undefined;
  let seen: ReadonlyMap<string, Seen> = new Map();
  const listeners = new Set<() => void>();

  const tell = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    setActors(next: readonly Actor[]) {
      actors = next;
      shown = next.map(atRest);
      commands = [];
      if (selected !== undefined && !next.some(({ id }) => id === selected)) selected = undefined;
      tell();
    },
    actors: () => actors,
    show(poses: readonly ActorPose[]) {
      let changed = false;
      const next = shown.map((before) => {
        const pose = poses.find(({ id }) => id === before.id);
        if (!pose || same(before, pose)) return before;
        changed = true;
        return { ...before, ...pose };
      });
      if (!changed) return;
      shown = next;
      tell();
    },
    shown: () => shown,
    seen: () => seen,
    see(next: ReadonlyMap<string, Seen>) {
      const unchanged =
        next.size === seen.size &&
        [...next].every(([id, now]) => {
          const before = seen.get(id);
          return (
            before !== undefined &&
            (Object.keys(now) as (keyof Seen)[]).every((key) => before[key] === now[key])
          );
        });
      if (unchanged) return;
      seen = next;
      tell();
    },
    ask(id: string, command: ActorCommand): boolean {
      if (!actors.some((actor) => actor.id === id)) return false;
      const last = commands.at(-1);
      if (command.kind === 'stroke' && last?.id === id && last.command.kind === 'stroke')
        last.command = command;
      else commands.push({ id, command });
      tell();
      return true;
    },
    takeCommands() {
      const taken = commands;
      commands = [];
      return taken;
    },
    get waiting() {
      return commands.length > 0;
    },
    selected: () => selected,
    select(id: string | undefined) {
      const next = id !== undefined && actors.some((actor) => actor.id === id) ? id : undefined;
      if (next === selected) return;
      selected = next;
      tell();
    },
    wander: () => (wander ??= wanderAtFirst()),
    setWander(on: boolean) {
      if (on === (wander ??= wanderAtFirst())) return;
      wander = on;
      storeWander(on);
      tell();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type ActorStore = ReturnType<typeof createActorStore>;

export const actorStore = createActorStore();

import { restPose, strollAt, type Actor, type ActorPose } from './stroll';

export interface ShownActor extends ActorPose {
  id: string;
  name: string;
  model: Actor['model'];
  levelId: string;
}

export function createActorStore() {
  let actors: readonly Actor[] = [];
  let shown: readonly ShownActor[] = [];
  const asked = new Set<string>();
  const strolls = new Map<string, number>();
  const listeners = new Set<() => void>();

  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const show = (actor: Actor, pose: ActorPose): ShownActor => ({
    id: actor.id,
    name: actor.name,
    model: actor.model,
    levelId: actor.rest.levelId,
    ...pose,
  });
  const same = (a: ShownActor, b: ShownActor) =>
    a.x === b.x && a.z === b.z && a.yaw === b.yaw && a.state === b.state && a.moving === b.moving;

  return {
    setActors(next: readonly Actor[]) {
      actors = next;
      const ids = new Set(next.map(({ id }) => id));
      for (const id of [...asked]) if (!ids.has(id)) asked.delete(id);
      for (const id of [...strolls.keys()]) if (!ids.has(id)) strolls.delete(id);
      shown = next.map((actor) => show(actor, restPose(actor)));
      tell();
    },
    ask(id: string) {
      const actor = actors.find((candidate) => candidate.id === id);
      if (!actor?.stretch || strolls.has(id) || asked.has(id)) return false;
      asked.add(id);
      tell();
      return true;
    },
    get waiting() {
      return asked.size > 0;
    },
    tick(now: number): boolean {
      for (const id of asked) strolls.set(id, now);
      asked.clear();
      let moving = false;
      let changed = false;
      const next = actors.map((actor, i) => {
        const started = strolls.get(actor.id);
        const pose = started === undefined ? restPose(actor) : strollAt(actor, now - started);
        if (started !== undefined && !pose.moving) strolls.delete(actor.id);
        moving ||= pose.moving;
        const made = show(actor, pose);
        const before = shown[i];
        if (before && same(before, made)) return before;
        changed = true;
        return made;
      });
      if (changed) {
        shown = next;
        tell();
      }
      return moving;
    },
    shown: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type ActorStore = ReturnType<typeof createActorStore>;

export const actorStore = createActorStore();

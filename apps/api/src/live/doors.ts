import type { HomeId } from '@my-home/shared';
import { LIVE_DOORS, type LiveDoor, type LiveDoorObservation } from '@my-home/shared/live';
import { take, type Bucket } from './limit';

interface HomeDoors {
  readonly doors: Map<string, LiveDoor>;
  readonly writes: Bucket;
}

export function doorBook(now: () => number) {
  const homes = new Map<HomeId, HomeDoors>();
  return {
    list: (homeId: HomeId): LiveDoor[] => [...(homes.get(homeId)?.doors.values() ?? [])],
    count: () => [...homes.values()].reduce((n, home) => n + home.doors.size, 0),

    observe(homeId: HomeId, openingId: string, observed: LiveDoorObservation): LiveDoor {
      let home = homes.get(homeId);
      if (!home) {
        home = {
          doors: new Map(),
          writes: { tokens: LIVE_DOORS.writesPerSecond, filledAt: now() },
        };
        homes.set(homeId, home);
      }
      take(home.writes, now(), LIVE_DOORS.writesPerSecond, 'of doors per home');
      const door: LiveDoor = {
        openingId,
        angle: observed.angle,
        confidence: observed.confidence,
        observedAt: new Date(now()).toISOString(),
      };
      home.doors.set(openingId, door);
      return door;
    },

    forget(homeId: HomeId, openingId: string): boolean {
      const home = homes.get(homeId);
      if (!home?.doors.delete(openingId)) return false;
      if (!home.doors.size) homes.delete(homeId);
      return true;
    },
  };
}

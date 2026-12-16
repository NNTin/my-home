import type { HomeId } from '@my-home/shared';
import { LIVE_DOORS, type LiveDoor, type LiveDoorObservation } from '@my-home/shared/live';
import { take, type Bucket } from './limit';

export function doorBook(now: () => number) {
  const homes = new Map<HomeId, Map<string, LiveDoor>>();
  const writes = new Map<HomeId, Bucket>();

  const write = (homeId: HomeId) => {
    let bucket = writes.get(homeId);
    if (!bucket) {
      bucket = { tokens: LIVE_DOORS.writesPerSecond, filledAt: now() };
      writes.set(homeId, bucket);
    }
    take(bucket, now(), LIVE_DOORS.writesPerSecond, 'of doors per home');
  };

  return {
    list: (homeId: HomeId): LiveDoor[] => [...(homes.get(homeId)?.values() ?? [])],
    count: () => [...homes.values()].reduce((n, doors) => n + doors.size, 0),

    observe(homeId: HomeId, openingId: string, observed: LiveDoorObservation): LiveDoor {
      write(homeId);
      let doors = homes.get(homeId);
      if (!doors) {
        doors = new Map();
        homes.set(homeId, doors);
      }
      const door: LiveDoor = {
        openingId,
        angle: observed.angle,
        confidence: observed.confidence,
        observedAt: new Date(now()).toISOString(),
      };
      doors.set(openingId, door);
      return door;
    },

    forget(homeId: HomeId, openingId: string): boolean {
      const doors = homes.get(homeId);
      if (!doors?.has(openingId)) return false;
      write(homeId);
      doors.delete(openingId);
      if (!doors.size) homes.delete(homeId);
      return true;
    },
  };
}

import { LIVE_DOORS } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import type { DoorFit } from './fit';
import { DoorWatch, WINDOW_MS } from './watch';

const fit = (angle: number, confidence = 0.9, openingId = 'door'): DoorFit => ({
  openingId,
  angle,
  confidence,
  support: 100,
  through: 0,
});

describe('DoorWatch', () => {
  it('sends a door once two confident fits agree', () => {
    const watch = new DoorWatch();
    expect(watch.see(fit(30), 0)).toBeNull();
    expect(watch.see(fit(32), 200)).toEqual({ openingId: 'door', angle: 30, confidence: 0.9 });
  });

  it('sends a reading, never an average of two that disagree', () => {
    const watch = new DoorWatch();
    expect(watch.see(fit(0), 0)).toBeNull();
    expect(watch.see(fit(20), 150)).toBeNull();
    expect(watch.see(fit(0), 300)?.angle).toBe(0);
  });

  it('outvotes a single wrong fit', () => {
    const watch = new DoorWatch();
    watch.see(fit(0), 0);
    expect(watch.see(fit(0), 150)?.angle).toBe(0);
    expect(watch.see(fit(90), 300)).toBeNull();
    expect(watch.see(fit(0), 450)).toBeNull();
  });

  it('ignores fits at low confidence without forgetting the ones before', () => {
    const watch = new DoorWatch();
    const low = LIVE_DOORS.leastConfidence - 0.01;
    expect(watch.see(fit(30), 0)).toBeNull();
    expect(watch.see(fit(80, low), 150)).toBeNull();
    expect(watch.see(fit(30), 300)?.angle).toBe(30);
  });

  it('follows a door that turns within a second of it stopping', () => {
    const watch = new DoorWatch();
    watch.see(fit(0), 0);
    expect(watch.see(fit(0), 150)?.angle).toBe(0);
    let sent: number | undefined;
    let at = 300;
    let stopped = Infinity;
    for (const angle of [20, 45, 70, 90, 90, 90, 90, 90]) {
      at += 150;
      if (angle === 90) stopped = Math.min(stopped, at);
      const door = watch.see(fit(angle), at);
      if (door) {
        sent = door.angle;
        break;
      }
    }
    expect(sent).toBe(90);
    expect(at - stopped).toBeLessThanOrEqual(WINDOW_MS / 2);
  });

  it('forgets fits older than its window', () => {
    const watch = new DoorWatch();
    watch.see(fit(10), 0);
    expect(watch.see(fit(40), WINDOW_MS + 1)).toBeNull();
    expect(watch.see(fit(41), WINDOW_MS + 150)?.angle).toBe(40);
  });

  it('sends on a change over 5°, or every 2 s while the door stays in view', () => {
    const watch = new DoorWatch();
    watch.see(fit(30), 0);
    expect(watch.see(fit(30), 200)?.angle).toBe(30);
    expect(watch.see(fit(33), 400)).toBeNull();
    expect(watch.see(fit(38), 1300)).toBeNull();
    expect(watch.see(fit(38), 1500)?.angle).toBe(38);
    expect(watch.see(fit(38), 1700)).toBeNull();
    expect(watch.see(fit(38), 1400 + LIVE_DOORS.repeatMs)).toBeNull();
    expect(watch.see(fit(38), 1500 + LIVE_DOORS.repeatMs)?.angle).toBe(38);
  });

  it('keeps doors apart and sends again after a failed send', () => {
    const watch = new DoorWatch();
    watch.see(fit(0, 0.9, 'a'), 0);
    watch.see(fit(90, 0.9, 'b'), 0);
    expect(watch.see(fit(0, 0.9, 'a'), 200)?.angle).toBe(0);
    expect(watch.see(fit(90, 0.9, 'b'), 200)?.angle).toBe(90);
    expect(watch.see(fit(0, 0.9, 'a'), 400)).toBeNull();
    watch.failed('a');
    expect(watch.see(fit(0, 0.9, 'a'), 600)?.angle).toBe(0);
  });
});

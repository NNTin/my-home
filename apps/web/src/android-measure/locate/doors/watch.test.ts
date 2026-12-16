import { LIVE_DOORS } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import type { DoorFit } from './fit';
import { DoorWatch } from './watch';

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
    expect(watch.see(fit(32), 200)).toEqual({ openingId: 'door', angle: 31, confidence: 0.9 });
  });

  it('sends nothing at low confidence, and a low fit breaks the agreement', () => {
    const watch = new DoorWatch();
    const low = LIVE_DOORS.leastConfidence - 0.01;
    expect(watch.see(fit(30, low), 0)).toBeNull();
    expect(watch.see(fit(30, low), 200)).toBeNull();
    expect(watch.see(fit(30), 400)).toBeNull();
    expect(watch.see(fit(30, low), 600)).toBeNull();
    expect(watch.see(fit(30), 800)).toBeNull();
    expect(watch.see(fit(30), 1000)).not.toBeNull();
  });

  it('waits while the fits disagree or lie far apart in time', () => {
    const watch = new DoorWatch();
    watch.see(fit(10), 0);
    expect(watch.see(fit(40), 200)).toBeNull();
    expect(watch.see(fit(40), 5000)).toBeNull();
    expect(watch.see(fit(41), 5200)).not.toBeNull();
  });

  it('sends on a change over 5°, or every 2 s while the door stays in view', () => {
    const watch = new DoorWatch();
    watch.see(fit(30), 0);
    expect(watch.see(fit(30), 200)?.angle).toBe(30);
    expect(watch.see(fit(33), 400)).toBeNull();
    expect(watch.see(fit(36), 600)).toBeNull();
    expect(watch.see(fit(38), 800)?.angle).toBe(37);
    expect(watch.see(fit(38), 1000)).toBeNull();
    expect(watch.see(fit(38), 600 + LIVE_DOORS.repeatMs)).toBeNull();
    expect(watch.see(fit(38), 800 + LIVE_DOORS.repeatMs)?.angle).toBe(38);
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

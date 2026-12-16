// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { DoorSwing } from '@my-home/shared';
import { LIVE_DOORS } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { fitDoor, type DoorFit } from './fit';
import type { Ray } from './rays';
import { DoorWatch, WINDOW_MS, type DoorSend } from './watch';

const STEP_M = 0.02;
const HEAD_BYTES = 7;

const door = (openingId: string, width: number, thickness: number, top: number): DoorSwing => ({
  openingId,
  levelId: 'souterrain',
  pivot: [0, 0],
  closed: [1, 0],
  opened: [0, 1],
  width,
  thickness,
  bottom: 0,
  top,
});

const DOORS = [
  { swing: door('patio', 1, 0.48, 2.05), angle: 0 },
  { swing: door('work-room', 0.82, 0.24, 2), angle: 90 },
  { swing: door('bath-room', 0.82, 0.24, 2), angle: 0 },
  { swing: door('bed-room', 0.82, 0.24, 2), angle: 0 },
];

interface Check {
  t: number;
  door: number;
  eye: Ray;
  ends: Ray[];
}

function checks(): Check[] {
  const bytes = gunzipSync(
    readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), 's23-doors.bin.gz')),
  );
  const all: Check[] = [];
  const ray = (at: number): Ray => ({
    x: bytes.readInt8(at) * STEP_M,
    z: bytes.readInt8(at + 1) * STEP_M,
    height: bytes.readInt8(at + 2) * STEP_M,
  });
  for (let at = 0; at < bytes.length;) {
    const t = bytes.readUInt32LE(at);
    const index = bytes.readUInt8(at + 4);
    const count = bytes.readUInt16LE(at + 5);
    at += HEAD_BYTES + 1;
    const eye = ray(at);
    at += 3;
    const ends = Array.from({ length: count }, (_, k) => ray(at + k * 3));
    at += count * 3;
    all.push({ t, door: index, eye, ends });
  }
  return all;
}

function replay() {
  const watch = new DoorWatch();
  const fits = new Map<string, DoorFit[]>();
  const sends = new Map<string, (DoorSend & { t: number })[]>();
  const firstSure = new Map<string, number>();
  for (const { t, door: index, eye, ends } of checks()) {
    const swing = DOORS[index]?.swing;
    if (!swing) throw new Error(`no door ${index}`);
    const fit = fitDoor(swing, { eye, ends });
    if (!fit) continue;
    fits.set(swing.openingId, [...(fits.get(swing.openingId) ?? []), fit]);
    if (fit.confidence >= LIVE_DOORS.leastConfidence && !firstSure.has(swing.openingId))
      firstSure.set(swing.openingId, t);
    const send = watch.see(fit, t);
    if (send) sends.set(send.openingId, [...(sends.get(send.openingId) ?? []), { ...send, t }]);
  }
  return { fits, sends, firstSure };
}

const sure = (fits: readonly DoorFit[]) =>
  fits.filter(({ confidence }) => confidence >= LIVE_DOORS.leastConfidence);

describe('the doors of an S23 walk through the souterrain', () => {
  const { fits, sends, firstSure } = replay();

  it('reads each closed door as closed, within 5° nearly every time', () => {
    for (const { swing, angle } of DOORS.filter((d) => d.angle === 0)) {
      const read = sure(fits.get(swing.openingId) ?? []);
      expect(read.length, swing.openingId).toBeGreaterThanOrEqual(30);
      const close = read.filter((fit) => Math.abs(fit.angle - angle) <= 5).length;
      expect(close / read.length, swing.openingId).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('sends only closed for the closed doors, again while they stay in view', () => {
    for (const { swing } of DOORS.filter((d) => d.angle === 0)) {
      const sent = sends.get(swing.openingId) ?? [];
      expect(sent.length, swing.openingId).toBeGreaterThanOrEqual(4);
      for (const send of sent) expect(send.angle, swing.openingId).toBeLessThanOrEqual(5);
    }
  });

  it('reads the wide open door as open', () => {
    const read = sure(fits.get('work-room') ?? []);
    expect(read.length).toBeGreaterThanOrEqual(5);
    for (const fit of read) expect(fit.angle).toBeGreaterThanOrEqual(70);
    const sent = sends.get('work-room') ?? [];
    expect(sent.length).toBeGreaterThan(0);
    for (const send of sent) expect(send.angle).toBeGreaterThanOrEqual(70);
  });

  it('sends a door within a second of first reading it', () => {
    for (const { swing } of DOORS) {
      const sent = sends.get(swing.openingId)?.[0]?.t ?? Infinity;
      const seen = firstSure.get(swing.openingId) ?? -Infinity;
      expect(sent - seen, swing.openingId).toBeLessThan(WINDOW_MS);
    }
  });
});

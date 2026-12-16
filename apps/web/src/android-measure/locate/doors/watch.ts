import { LIVE_DOORS, type LiveDoorObservation } from '@my-home/shared/live';
import type { DoorFit } from './fit';

export const WINDOW_MS = 600;
export const FITS_LEAST = 2;
export const SPREAD_DEGREES = 10;

interface Seen {
  angle: number;
  at: number;
}

export interface DoorSend extends LiveDoorObservation {
  openingId: string;
}

const tenth = (value: number) => Math.round(value * 10) / 10;

function settled(recent: readonly Seen[]): number | null {
  if (recent.length < FITS_LEAST) return null;
  const angles = recent.map(({ angle }) => angle).sort((a, b) => a - b);
  const middle = angles[Math.floor((angles.length - 1) / 2)] ?? 0;
  const near = angles.filter((angle) => Math.abs(angle - middle) <= SPREAD_DEGREES).length;
  return near * 2 > angles.length ? middle : null;
}

export class DoorWatch {
  private readonly seen = new Map<string, Seen[]>();
  private readonly sent = new Map<string, Seen>();

  see(fit: DoorFit, at: number): DoorSend | null {
    const { openingId } = fit;
    const recent = (this.seen.get(openingId) ?? []).filter((s) => at - s.at <= WINDOW_MS);
    if (fit.confidence >= LIVE_DOORS.leastConfidence) recent.push({ angle: fit.angle, at });
    this.seen.set(openingId, recent);
    if (fit.confidence < LIVE_DOORS.leastConfidence) return null;
    const middle = settled(recent);
    if (middle === null) return null;
    const angle = tenth(middle);
    const last = this.sent.get(openingId);
    if (
      last &&
      Math.abs(angle - last.angle) <= LIVE_DOORS.changeDegrees &&
      at - last.at < LIVE_DOORS.repeatMs
    )
      return null;
    this.sent.set(openingId, { angle, at });
    return { openingId, angle, confidence: Math.round(fit.confidence * 100) / 100 };
  }

  failed(openingId: string): void {
    this.sent.delete(openingId);
  }
}

import { LIVE_DOORS, type LiveDoorObservation } from '@my-home/shared/live';
import type { DoorFit } from './fit';

export const AGREE_DEGREES = 5;
export const AGREE_WITHIN_MS = 1500;

interface Seen {
  angle: number;
  at: number;
}

export interface DoorSend extends LiveDoorObservation {
  openingId: string;
}

const tenth = (value: number) => Math.round(value * 10) / 10;

export class DoorWatch {
  private readonly seen = new Map<string, Seen>();
  private readonly sent = new Map<string, Seen>();

  see(fit: DoorFit, at: number): DoorSend | null {
    const { openingId } = fit;
    const before = this.seen.get(openingId);
    if (fit.confidence < LIVE_DOORS.leastConfidence) {
      this.seen.delete(openingId);
      return null;
    }
    this.seen.set(openingId, { angle: fit.angle, at });
    if (
      !before ||
      at - before.at > AGREE_WITHIN_MS ||
      Math.abs(fit.angle - before.angle) > AGREE_DEGREES
    )
      return null;
    const angle = tenth((fit.angle + before.angle) / 2);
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

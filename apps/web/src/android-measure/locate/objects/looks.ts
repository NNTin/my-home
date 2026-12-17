import type { Appearance, AppearanceRequest } from '@my-home/shared/masks';
import { failureOf } from '../../../api';
import { categoryOf } from './categories';
import { cropOf, touches, type Crop, type Size } from './crops';
import type { Inference } from './inference';
import { PEOPLE_FOR_MS, RETRY_MOST_MS, RETRY_MS, SEND_EVERY_MS } from './plan';
import { likeness, runs, type LooksReport } from './report';
import type { Look } from './tracks';
import type { Box, Found, View } from './types';

export interface Seen extends Size {
  id: number;
  view: View;
  found: readonly Found[];
  pets: readonly (number | null)[];
}

export interface LooksDeps {
  now(): number;
  inference(sharing: Sharing): Inference;
  cut(picture: number, crop: Crop): void;
  ask(homeId: string, request: AppearanceRequest, signal: AbortSignal): Promise<Appearance>;
  keep(track: number, look: Look): void;
}

export interface Sharing {
  homeId: string;
  signal: AbortSignal;
}

export type Cut = { id: number; ms: number; jpeg: string } | { id: number; error: string };

interface Job {
  picture: number;
  track: number;
  sharing: Sharing;
  crop: Crop;
}

const whyOf = (error: unknown): string =>
  failureOf(error).message.replace(/^[A-Z]+ \S+ failed: /, '');

export class PetLooks {
  private job: Job | null = null;
  private nextAt = -Infinity;
  private failedInARow = 0;
  private inference: Inference = 'unknown';
  private readonly askedAt = new Map<number, number>();
  private people: { at: number; box: Box }[] = [];
  private readonly counts = { sent: 0, withPeople: 0, withAnimals: 0, small: 0 };
  private readonly roundTrip: number[] = [];
  private readonly cutMs: number[] = [];
  private readonly sides: number[] = [];
  private readonly kilobytes: number[] = [];
  private readonly failures = new Map<string, number>();

  constructor(private readonly deps: LooksDeps) {}

  see(sharing: Sharing | null, seen: Seen) {
    const now = this.deps.now();
    this.people = this.people.filter(({ at }) => now - at < PEOPLE_FOR_MS);
    for (const { name, box } of seen.found)
      if (categoryOf(name) === 'people') this.people.push({ at: now, box });
    if (this.job?.sharing.signal.aborted) this.job = null;
    if (sharing === null || sharing.signal.aborted || this.job || now < this.nextAt) return;
    this.inference = this.deps.inference(sharing);
    if (this.inference !== 'on') return;
    const waiting = seen.found
      .flatMap(({ box, cut }, index) => {
        const track = seen.pets[index] ?? null;
        return track === null || cut ? [] : [{ track, box, index }];
      })
      .sort((a, b) => (this.askedAt.get(a.track) ?? 0) - (this.askedAt.get(b.track) ?? 0));
    for (const { track, box, index } of waiting) {
      const crop = cropOf(box, seen, seen.view);
      if (!crop) {
        this.counts.small++;
        continue;
      }
      if (this.people.some((person) => touches(crop, person.box, seen))) {
        this.counts.withPeople++;
        continue;
      }
      const animals = seen.found.filter(
        (other, at) => at !== index && categoryOf(other.name) === 'animals',
      );
      if (animals.some((other) => touches(crop, other.box, seen))) {
        this.counts.withAnimals++;
        continue;
      }
      this.job = { picture: seen.id, track, sharing, crop };
      this.askedAt.set(track, now);
      this.nextAt = now + SEND_EVERY_MS;
      this.deps.cut(seen.id, crop);
      return;
    }
  }

  async cutOut(cut: Cut): Promise<void> {
    const job = this.job;
    if (job?.picture !== cut.id) return;
    const { homeId, signal } = job.sharing;
    if (signal.aborted) {
      this.job = null;
      return;
    }
    try {
      if ('error' in cut) throw new Error(cut.error);
      this.cutMs.push(cut.ms);
      this.sides.push(Math.min(job.crop.width, job.crop.height));
      this.kilobytes.push((cut.jpeg.length * 3) / 4 / 1000);
      this.counts.sent++;
      const from = this.deps.now();
      const { mask, vector } = await this.deps.ask(
        homeId,
        { category: 'pet', box: job.crop.box, jpeg: cut.jpeg },
        signal,
      );
      if (signal.aborted) return;
      this.roundTrip.push(this.deps.now() - from);
      this.failedInARow = 0;
      this.deps.keep(job.track, {
        model: vector.model,
        values: vector.values,
        coverage: mask.coverage,
        confidence: mask.confidence,
      });
    } catch (error) {
      if (signal.aborted) return;
      const why = whyOf(error);
      this.failures.set(why, (this.failures.get(why) ?? 0) + 1);
      const wait = Math.min(RETRY_MOST_MS, RETRY_MS * 2 ** this.failedInARow++);
      this.nextAt = this.deps.now() + wait;
    } finally {
      if (this.job === job) this.job = null;
    }
  }

  report(kept: readonly (readonly Look[])[]): LooksReport {
    const looks = kept.flat();
    return {
      ...this.counts,
      inference: this.inference,
      answer: runs(this.roundTrip),
      cut: runs(this.cutMs),
      side: runs(this.sides),
      kilobytes: runs(this.kilobytes),
      coverage: runs(looks.map(({ coverage }) => coverage)),
      confidence: runs(looks.map(({ confidence }) => confidence)),
      ...likeness(kept),
      failures: [...this.failures],
    };
  }
}

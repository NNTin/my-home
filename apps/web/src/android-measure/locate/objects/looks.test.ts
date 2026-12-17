import type { Appearance, AppearanceRequest, MasksStatus } from '@my-home/shared/masks';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiRequestError } from '../../../api';
import type { LiveReading } from '../../../live-feed/publish';
import { sharedSession, shareSession } from '../sharing';
import type { Crop } from './crops';
import { masksInference } from './inference';
import { PetLooks } from './looks';
import { RETRY_MOST_MS, RETRY_MS, SEND_EVERY_MS } from './plan';
import { objectLines } from './report';
import { ObjectsRun } from './run';
import { ObjectTracking } from './tracking';
import type { Found } from './types';

const PICTURE_MS = 200;
const FLOOR = { y: 0, levelId: 'souterrain' };
const DOWN = (25 * Math.PI) / 180;
const [cos, sin] = [Math.cos(DOWN), Math.sin(DOWN)];
const FRAME = {
  projection: [1.9, 0, 0, 0, 0, 0.88, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.1, 0],
  transform: [1, 0, 0, 0, 0, cos, -sin, 0, 0, sin, cos, 0, 0, 1.4, 0, 1],
  floorY: 0,
  plan: { yaw: 0, tx: 10, tz: 20, ty: 0 },
  depth: null,
};

const cat = (left = 0.4): Found => ({ name: 'cat', score: 0.8, box: [left, 0.4, 0.2, 0.15] });
const person = (left: number): Found => ({
  name: 'person',
  score: 0.4,
  box: [left, 0.1, 0.3, 0.8],
});
const appearance = (values: number[] = [1, 0]): Appearance => ({
  mask: { model: 'edgetam', width: 64, height: 64, png: 'iVBORw==', coverage: 0.5, confidence: 1 },
  vector: { model: 'dinov2-small-int8', values },
});
const unavailable = () =>
  new ApiRequestError('POST /api/x failed: This environment has no mask service', 503, {
    statusCode: 503,
    error: 'Service Unavailable',
    message: 'This environment has no mask service',
  });

type Ask = (request: AppearanceRequest) => Promise<Appearance>;

afterEach(() => shareSession(null));

function session(
  ask: Ask,
  {
    homeId = 'home',
    answerMs = 0,
    read,
  }: {
    homeId?: string | null;
    answerMs?: number;
    read?: (signal: AbortSignal) => Promise<MasksStatus>;
  } = {},
) {
  let now = 0;
  let id = 0;
  shareSession(homeId === null ? null : { homeId, floor: FLOOR });
  const signals: AbortSignal[] = [];
  const tracking = new ObjectTracking();
  const cuts: { picture: number; at: number; crop: Crop }[] = [];
  const asked: AppearanceRequest[] = [];
  const kept: number[] = [];
  const looks = new PetLooks({
    now: () => now,
    inference: read ? masksInference({ now: () => now, read }) : () => 'on',
    cut: (picture, crop) => cuts.push({ picture, at: now, crop }),
    ask: async (to, request, signal) => {
      expect(to).toBe(homeId);
      asked.push(request);
      signals.push(signal);
      const answer = await ask(request);
      now += answerMs;
      return answer;
    },
    keep: (track, look) => {
      kept.push(track);
      tracking.keep(track, look);
    },
  });
  const picture = (found: Found[], view: 'middle' | 'whole' = 'whole') => {
    const answers = tracking.answer(now, found, FRAME);
    const pets = answers.map(({ pet }) => pet);
    looks.see(sharedSession(), { id: id++, view, width: 320, height: 693, found, pets });
    const seen = tracking.readings(now, FLOOR);
    now += PICTURE_MS;
    return seen;
  };
  const cutOut = () => looks.cutOut({ id: cuts.at(-1)?.picture ?? -1, ms: 4, jpeg: '/9j/' });
  return {
    tracking,
    looks,
    cuts,
    asked,
    signals,
    kept,
    picture,
    cutOut,
    now: () => now,
    async watch(pictures: number, found: () => Found[]) {
      const seen = [];
      for (let n = 0; n < pictures; n++) {
        const before = cuts.length;
        seen.push(picture(found()));
        if (cuts.length > before) await cutOut();
      }
      return seen;
    },
    text: () =>
      objectLines({ ...new ObjectsRun(true).report(), looks: looks.report(tracking.looks) }).join(
        '\n',
      ),
  };
}

describe('the crops of the animals on the map', () => {
  it('are sent about once a second, only once the animal is shown', async () => {
    const s = session(async () => appearance());
    await s.watch(2, () => [cat()]);
    expect(s.cuts).toEqual([]);
    await s.watch(28, () => [cat()]);
    expect(s.cuts).toHaveLength(6);
    const steps = s.cuts.slice(1).map(({ at }, index) => at - (s.cuts[index]?.at ?? 0));
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(SEND_EVERY_MS);
    expect(s.asked[0]).toMatchObject({ category: 'pet', jpeg: '/9j/' });
    expect(s.asked[0]?.box).toEqual(s.cuts[0]?.crop.box);
  });

  it('are one at a time: the next waits for the answer, however late', async () => {
    let answer = (_: Appearance) => {};
    const s = session(() => new Promise((resolve) => (answer = resolve)));
    for (let n = 0; n < 4; n++) s.picture([cat()]);
    const sending = s.cutOut();
    for (let n = 0; n < 40; n++) s.picture([cat()]);
    expect(s.cuts).toHaveLength(1);
    expect(s.asked).toHaveLength(1);
    answer(appearance());
    await sending;
    s.picture([cat()]);
    expect(s.cuts).toHaveLength(2);
  });

  it('are never sent of anything but a tracked cat or dog', async () => {
    const s = session(async () => appearance());
    const sofa: Found = { name: 'couch', score: 0.9, box: [0.1, 0.4, 0.6, 0.3] };
    const bird: Found = { ...cat(), name: 'bird' };
    await s.watch(20, () => [person(0.1), sofa, bird]);
    expect(s.cuts).toEqual([]);
  });

  it('are never cut with a person in them, nor just after a person was there', async () => {
    const s = session(async () => appearance());
    await s.watch(20, () => [person(0.35), cat()]);
    expect(s.cuts).toEqual([]);
    await s.watch(4, () => [cat()]);
    expect(s.cuts).toEqual([]);
    await s.watch(3, () => [cat()]);
    expect(s.cuts).toHaveLength(1);
    expect(s.text()).toContain(
      '22 with people in or at the crop, 0 with another animal in or at the crop, 0 too small',
    );
    const beside = session(async () => appearance());
    await beside.watch(4, () => [person(0.7), cat(0.05)]);
    expect(beside.cuts).toHaveLength(1);
  });

  it('are never cut with another animal in or at them', async () => {
    const s = session(async () => appearance());
    const wide = (left: number): Found => ({ ...cat(), box: [left, 0.4, 0.35, 0.15] });
    await s.watch(20, () => [wide(0.1), wide(0.5)]);
    expect(s.cuts).toEqual([]);
    expect(s.tracking.report()).toMatchObject({ crowded: 0 });
    expect(s.text()).toContain(
      '0 with people in or at the crop, 36 with another animal in or at the crop',
    );
  });

  it('are never cut of two animals within 0.8 m of each other', async () => {
    const s = session(async () => appearance());
    await s.watch(20, () => [cat(0.3), cat(0.5)]);
    expect(s.cuts).toEqual([]);
    expect(s.tracking.report().crowded).toBe(36);
  });

  it('do not leave the phone while Share position is off', async () => {
    const s = session(async () => appearance(), { homeId: null });
    await s.watch(30, () => [cat()]);
    expect(s.cuts).toEqual([]);
    expect(s.tracking.visible).toBe(1);
  });

  it('take turns between two animals', async () => {
    const s = session(async () => appearance());
    await s.watch(24, () => [cat(0), cat(0.8)]);
    expect(s.kept).toEqual([1, 2, 1, 2, 1]);
  });

  it('leave out a box the middle square cut off', () => {
    const s = session(async () => appearance());
    for (let n = 0; n < 10; n++) s.picture([{ ...cat(), cut: true }], 'middle');
    expect(s.cuts).toEqual([]);
  });
});

describe('a masks service that is off, slow or broken', () => {
  const path = (step: number) => [cat(0.1 + step * 0.01)];
  const walk = async (ask: Ask, homeId: string | null = 'home') => {
    const s = session(ask, { homeId });
    let step = 0;
    return { seen: await s.watch(50, () => path(step++)), s };
  };

  it('changes nothing about the markers', async () => {
    const { seen: without } = await walk(async () => appearance(), null);
    expect(without.flat().filter(Boolean).length).toBeGreaterThan(40);
    const off = await walk(() => Promise.reject(unavailable()));
    expect(off.s.asked.length).toBeGreaterThan(0);
    expect(off.seen).toEqual(without);
    const silent = session(() => new Promise<never>(() => {}));
    const seen = [];
    for (let n = 0; n < 50; n++) {
      const before = silent.cuts.length;
      seen.push(silent.picture(path(n)));
      if (silent.cuts.length > before) void silent.cutOut();
    }
    expect(silent.asked).toHaveLength(1);
    expect(seen).toEqual(without);
  });

  it('is asked less and less often, and again at once a second when it is back', async () => {
    let off = true;
    const s = session(() => (off ? Promise.reject(unavailable()) : Promise.resolve(appearance())));
    await s.watch(1000, () => [cat()]);
    const steps = s.cuts.slice(1).map(({ at }, index) => at - (s.cuts[index]?.at ?? 0));
    const waits = [1, 2, 4, 8].map((times) => times * RETRY_MS);
    expect(steps).toEqual(
      [...waits, RETRY_MOST_MS, RETRY_MOST_MS].map((wait) => wait + PICTURE_MS),
    );
    expect(s.text()).toContain(
      '7 sent, 0 answered; from sending to the answer not measured; failures: This environment has no mask service (7 times)',
    );
    expect(s.text()).not.toMatch(/the masks:|likeness/);
    off = false;
    const before = s.cuts.length;
    await s.watch(400, () => [cat()]);
    expect(s.cuts.length - before).toBeGreaterThan(20);
  });

  it('goes on after a crop the worker could not cut', async () => {
    const s = session(async () => appearance());
    for (let n = 0; n < 3; n++) s.picture([cat()]);
    await s.looks.cutOut({ id: 99, error: 'of another picture' });
    await s.looks.cutOut({ id: s.cuts[0]?.picture ?? -1, error: 'no canvas for a crop' });
    expect(s.asked).toEqual([]);
    await s.watch(30, () => [cat()]);
    expect(s.asked.length).toBeGreaterThan(0);
    expect(s.text()).toContain('failures: no canvas for a crop (once)');
  });
});

describe('a home whose api has the masks service off', () => {
  const status = (inference: MasksStatus['inference']) => async () => ({ inference });
  const away = () => Promise.reject(new TypeError('Failed to fetch'));
  const walk = async (s: ReturnType<typeof session>, pictures: number) => {
    const seen = [];
    for (let n = 0; n < pictures; n++) {
      const before = s.cuts.length;
      seen.push(s.picture([cat(0.1 + (n % 50) * 0.01)]));
      for (let tick = 0; tick < 3; tick++) await Promise.resolve();
      if (s.cuts.length > before) await s.cutOut();
    }
    return seen;
  };
  const restart = () => {
    shareSession(null);
    shareSession({ homeId: 'home', floor: FLOOR });
  };

  it('cuts no crop, sends none and waits for no retry, however often a cat is seen', async () => {
    let reads = 0;
    const s = session(async () => appearance(), {
      read: (signal) => {
        reads++;
        expect(signal).toBe(sharedSession()?.signal);
        return status('off')();
      },
    });
    const seen = await walk(s, 1000);
    expect(s.cuts).toEqual([]);
    expect(s.asked).toEqual([]);
    expect(reads).toBe(1);
    expect(s.tracking.visible).toBe(1);
    const text = s.text();
    expect(seen).toEqual(
      await walk(
        session(async () => appearance()),
        1000,
      ),
    );
    expect(text).toContain('- crops for the masks service: none, the masks service is off');
  });

  it('sends nothing while it is unknown, and begins once a later read says on', async () => {
    let reads = 0;
    let answer: () => Promise<MasksStatus> = away;
    const s = session(async () => appearance(), {
      read: () => {
        reads++;
        return answer();
      },
    });
    await walk(s, 200);
    expect(s.cuts).toEqual([]);
    expect(s.asked).toEqual([]);
    expect(reads).toBe(4);
    answer = status('on');
    await walk(s, 400);
    expect(reads).toBe(5);
    expect(s.cuts.length).toBeGreaterThan(5);
    expect(s.asked).toHaveLength(s.cuts.length);
    expect(s.kept.length).toBe(s.cuts.length);
  });

  it('is read again by a new sharing session, which picks up a changed api', async () => {
    let inference: MasksStatus['inference'] = 'off';
    let reads = 0;
    const s = session(async () => appearance(), {
      read: async () => {
        reads++;
        return { inference };
      },
    });
    await walk(s, 100);
    expect(s.cuts).toEqual([]);
    inference = 'on';
    await walk(s, 100);
    expect(s.cuts).toEqual([]);
    restart();
    await walk(s, 100);
    expect(reads).toBe(2);
    expect(s.cuts.length).toBeGreaterThan(5);
    inference = 'off';
    restart();
    const before = s.cuts.length;
    await walk(s, 100);
    expect(s.cuts).toHaveLength(before);
  });

  it('takes no answer of a read from before Stop sharing', async () => {
    const reads: { signal: AbortSignal; answer: (status: MasksStatus) => void }[] = [];
    const s = session(async () => appearance(), {
      read: (signal) => new Promise((answer) => reads.push({ signal, answer })),
    });
    await walk(s, 5);
    expect(reads).toHaveLength(1);
    shareSession(null);
    expect(reads[0]?.signal.aborted).toBe(true);
    reads[0]?.answer({ inference: 'on' });
    await walk(s, 50);
    expect(s.cuts).toEqual([]);
    shareSession({ homeId: 'home', floor: FLOOR });
    await walk(s, 50);
    expect(reads).toHaveLength(2);
    expect(s.cuts).toEqual([]);
    reads[1]?.answer({ inference: 'off' });
    reads[0]?.answer({ inference: 'on' });
    await walk(s, 100);
    expect(s.cuts).toEqual([]);
    expect(s.asked).toEqual([]);
  });

  it('still backs off from a service that is on but failing, and recovers', async () => {
    let failing = true;
    const s = session(
      () => (failing ? Promise.reject(unavailable()) : Promise.resolve(appearance())),
      { read: status('on') },
    );
    await walk(s, 200);
    const steps = s.cuts.slice(1).map(({ at }, index) => at - (s.cuts[index]?.at ?? 0));
    expect(steps).toEqual([1, 2, 4].map((times) => times * RETRY_MS + PICTURE_MS));
    failing = false;
    const before = s.kept.length;
    await walk(s, 300);
    expect(s.kept.length - before).toBeGreaterThan(5);
  });
});

describe('the answers', () => {
  it('stay with their animal, the last twenty, and the report says how alike they are', async () => {
    let turn = 0;
    const s = session(async () => appearance(turn++ % 2 ? [0.6, 0.8] : [1, 0]), { answerMs: 300 });
    await s.watch(260, () => [cat(0), cat(0.8)]);
    expect(s.tracking.looks.map(({ length }) => length)).toEqual([20, 20]);
    const text = s.text();
    expect(text).toContain('from sending to the answer 300.0 ms median, 300.0 ms p95');
    expect(text).toContain(
      'covers 50 % of its crop, confidence 100 % (medians of 40 kept answers)',
    );
    expect(text).toContain('of one sighting 1.00 median (380 pairs)');
    expect(text).toContain('of different sightings 0.60 median (400 pairs)');
  });

  it('are gone with a track that is forgotten, and a late one is dropped', async () => {
    const s = session(async () => appearance());
    await s.watch(4, () => [cat()]);
    expect(s.tracking.looks).toHaveLength(1);
    s.tracking.readings(s.now() + 5_000, FLOOR);
    expect(s.tracking.looks).toHaveLength(1);
    s.tracking.readings(s.now() + 11 * 60_000, FLOOR);
    expect(s.tracking.looks).toEqual([]);
    s.tracking.keep(1, { model: 'x', values: [1], coverage: 1, confidence: 1 });
    expect(s.tracking.looks).toEqual([]);
  });

  it('have no line of numbers while nothing was shared', () => {
    const report = new ObjectsRun(true).report();
    expect(objectLines({ ...report, looks: null })).toContain(
      '- crops for the masks service: none, Share position was off',
    );
    expect(objectLines(report).join('\n')).not.toContain('masks service');
  });
});

describe('an animal that looks like a cat this phone knows', () => {
  const vector = (values: number[]) => ({ model: 'dinov2-small-int8', values });
  const CHILI = { actorId: 'chili', vectors: [vector([1, 0, 0])] };
  const PEPPER = { actorId: 'pepper', vectors: [vector([0, 1, 0])] };
  const named = (readings: readonly (LiveReading | null)[] | undefined) =>
    (readings ?? []).flatMap((reading) => (reading ? [reading.actorId ?? null] : []));

  it('has no name before its first look, then the cat’s, and keeps it out of sight and back', async () => {
    const s = session(async () => appearance([1, 0, 0]));
    s.tracking.know([CHILI, PEPPER]);
    const seen = await s.watch(30, () => [cat()]);
    const shown = seen.filter((readings) => named(readings).length > 0);
    expect(named(shown[0])).toEqual([null]);
    expect(named(seen.at(-1))).toEqual(['chili']);
    expect(s.tracking.named).toEqual(['chili']);
    expect(named(s.tracking.readings(s.now() + 3_000, FLOOR))).toEqual([]);
    await s.watch(20, () => []);
    const back = await s.watch(2, () => [cat()]);
    expect(named(back.at(-1))).toEqual(['chili']);
    expect(s.tracking.alone?.looks).toHaveLength(1);
  });

  it('loses the name when another animal goes on in its track', async () => {
    let values = [1, 0, 0];
    const s = session(async () => appearance(values));
    s.tracking.know([CHILI, PEPPER]);
    await s.watch(30, () => [cat()]);
    values = [0, 0, 1];
    expect(named((await s.watch(40, () => [cat()])).at(-1))).toEqual([null]);
    values = [0, 1, 0];
    expect(named((await s.watch(40, () => [cat()])).at(-1))).toEqual(['pepper']);
  });

  it('shares a name with nobody: of two alike only the more alike has it', async () => {
    let turn = 0;
    const s = session(async () => appearance(turn++ % 2 ? [0.9, 0, 0.436] : [1, 0, 0]));
    s.tracking.know([CHILI]);
    const seen = await s.watch(60, () => [cat(0), cat(0.8)]);
    expect(named(seen.at(-1)).sort()).toEqual(['chili', null].sort());
    expect(s.tracking.alone).toBeNull();
  });

  it('is learned at once from the looks it already has', async () => {
    const s = session(async () => appearance([1, 0, 0]));
    const before = await s.watch(40, () => [cat()]);
    expect(named(before.at(-1))).toEqual([null]);
    expect(s.tracking.alone?.looks.length).toBeGreaterThan(5);
    s.tracking.know([CHILI]);
    expect(named(s.picture([cat()]))).toEqual(['chili']);
  });

  it('is in the report with its likeness, and how often the animal had a name', async () => {
    const s = session(async () => appearance([0.8, 0.6, 0]));
    s.tracking.know([CHILI]);
    await s.watch(28, () => [cat()]);
    const known = [{ actorId: 'chili', name: 'Chili', kept: 12, added: 5 }];
    const lines = (cats: { actorId: string; name: string; kept: number; added: number }[]) =>
      objectLines({
        ...new ObjectsRun(true).report(),
        cats: { known: cats, compared: s.tracking.comparison },
      });
    expect(lines(known)).toContain(
      '- cats this phone knows: Chili, 12 looks kept, 5 added in this session; likeness of 6 looks to it 0.80 median, 0.80 or more for 95 %',
    );
    expect(lines(known)).toContain('- recognised: an animal had a name after 4 of 6 looks');
    expect(lines([])).toContain('- cats this phone knows: none');
  });
});

describe('a crop on its way when Stop sharing is pressed', () => {
  const deferred = () => {
    const pending: { resolve: (answer: Appearance) => void; reject: (error: unknown) => void }[] =
      [];
    const ask: Ask = () =>
      new Promise<Appearance>((resolve, reject) => pending.push({ resolve, reject }));
    return { pending, ask };
  };
  const restart = () => {
    shareSession(null);
    shareSession({ homeId: 'home', floor: FLOOR });
  };
  const untilCut = (s: ReturnType<typeof session>, count: number) => {
    for (let n = 0; n < 20 && s.cuts.length < count; n++) s.picture([cat()]);
    expect(s.cuts).toHaveLength(count);
    return s.cuts[count - 1]?.picture ?? -1;
  };
  const jpeg = (s: ReturnType<typeof session>, id: number) =>
    s.looks.cutOut({ id, ms: 4, jpeg: '/9j/' });

  it('starts no request when the picture is cut after the stop', async () => {
    const s = session(async () => appearance());
    const picture = untilCut(s, 1);
    shareSession(null);
    await jpeg(s, picture);
    expect(s.asked).toEqual([]);
    expect(s.kept).toEqual([]);
    for (let n = 0; n < 20; n++) s.picture([cat()]);
    expect(s.cuts).toHaveLength(1);
  });

  it('is ignored after a restart for the same home, and a fresh crop is answered', async () => {
    const s = session(async () => appearance());
    const old = untilCut(s, 1);
    restart();
    const fresh = untilCut(s, 2);
    await jpeg(s, old);
    expect(s.asked).toEqual([]);
    await jpeg(s, fresh);
    expect(s.asked).toHaveLength(1);
    expect(s.kept).toEqual([1]);
  });

  it('is ignored when it arrives after a restart and before the next picture', async () => {
    const s = session(async () => appearance());
    const old = untilCut(s, 1);
    restart();
    await jpeg(s, old);
    expect(s.asked).toEqual([]);
    untilCut(s, 2);
  });

  type Pending = ReturnType<typeof deferred>['pending'];
  it.each<[string, (pending: Pending) => void]>([
    ['answer', (pending) => pending[0]?.resolve(appearance())],
    [
      'failure',
      (pending) => pending[0]?.reject(new DOMException('This operation was aborted', 'AbortError')),
    ],
  ])('is cancelled, and its late %s changes nothing of the new session', async (_, settle) => {
    const { pending, ask } = deferred();
    const s = session(ask);
    const sendingOld = jpeg(s, untilCut(s, 1));
    expect(s.signals[0]?.aborted).toBe(false);
    restart();
    expect(s.signals[0]?.aborted).toBe(true);
    const sendingNew = jpeg(s, untilCut(s, 2));
    expect(s.signals[1]?.aborted).toBe(false);
    settle(pending);
    await sendingOld;
    expect(s.kept).toEqual([]);
    for (let n = 0; n < 20; n++) s.picture([cat()]);
    expect(s.cuts).toHaveLength(2);
    pending[1]?.resolve(appearance());
    await sendingNew;
    expect(s.kept).toEqual([1]);
    const answered = s.now();
    untilCut(s, 3);
    expect((s.cuts[2]?.at ?? Infinity) - answered).toBeLessThan(RETRY_MS);
    expect(s.text()).toContain('2 sent, 1 answered');
    expect(s.text()).toContain('failures: none');
  });
});

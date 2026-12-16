import { describe, expect, it } from 'vitest';
import type { Look } from '../objects/tracks';
import type { Box } from '../objects/types';
import type { RecordingLine } from '../recording';
import { acceptance, acceptanceMarkdown, masksMarkdown } from './acceptance';
import { embeddersMarkdown, enrol, scoreEmbedder, type ClipLooks } from './embedders';
import { clipOf, parseLabels, type ClipLabels } from './labels';
import { maskJobs, skeleton } from './plan';
import { simulate, type Simulated } from './simulate';
import { iou, trackTruth } from './truth';

const SIZE = { width: 360, height: 780 };
const START = 10_000;
const STEP_MS = 200;
const AGE_MS = 150;
const MODEL = 'test-embedder';

interface Cat {
  id: string;
  x: (ms: number) => number;
  z: number;
  left: (ms: number) => number;
}

const box = (left: number): Box => [left, 0.45, 0.2, 0.12];

function recording(cats: readonly Cat[], seconds: number, gap?: [number, number]): RecordingLine[] {
  const lines: RecordingLine[] = [{ t: START, kind: 'video-start' }];
  for (let ms = 0; ms <= seconds * 1000; ms += STEP_MS) {
    const hidden = gap && ms >= gap[0] && ms < gap[1];
    lines.push({
      t: START + ms + AGE_MS,
      kind: 'objects',
      ageMs: AGE_MS,
      view: 'whole',
      found: hidden
        ? []
        : cats.map(({ x, z, left }) => ({
            name: 'cat',
            score: 0.8,
            box: box(left(ms)),
            at: { x: x(ms), z, how: 'depth' as const, raised: false },
          })),
    });
  }
  return lines;
}

const chili: Cat = {
  id: 'chili',
  x: (ms) => 1 + ms / 20_000,
  z: 1,
  left: (ms) => 0.05 + ms / 200_000,
};
const pepper: Cat = { id: 'pepper', x: () => 4, z: 1, left: () => 0.7 };

const vectorOf = (cat: string, n: number): number[] => {
  const wobble = Math.sin(n) * 0.1;
  const base = cat === 'chili' ? [1, wobble, 0.1] : [wobble, 1, 0.1];
  const length = Math.hypot(...base);
  return base.map((value) => value / length);
};

function looksFor(simulated: Simulated, truth: ReadonlyMap<number, string>): Map<string, Look> {
  return new Map(
    simulated.crops.map(({ key, track }, n) => [
      key,
      {
        model: MODEL,
        values: vectorOf(truth.get(track) ?? 'chili', n),
        coverage: 0.5,
        confidence: 1,
      },
    ]),
  );
}

const labelsOf = (clip: string, extra: Partial<ClipLabels>, cats: readonly Cat[]): ClipLabels => ({
  clip,
  kind: 'two-cats',
  cat: null,
  frames: [1200, 3800, 6200, 8800].map((ms) => ({
    ms,
    boxes: cats.map(({ id, left }) => ({
      kind: 'cat' as const,
      box: box(left(ms)),
      cat: id,
      visible: true,
    })),
  })),
  places: [],
  ...extra,
});

async function clipsOf() {
  const alone = recording([chili], 20);
  const two = recording([chili, pepper], 10, [5000, 8000]);
  const aloneLabels = labelsOf('alone-chili-1', { kind: 'alone', cat: 'chili', frames: [] }, [
    chili,
  ]);
  const aloneP = recording([pepper], 20);
  const alonePLabels = labelsOf('alone-pepper-1', { kind: 'alone', cat: 'pepper', frames: [] }, [
    pepper,
  ]);
  const twoLabels = labelsOf('two-cats-1', { places: [{ fromMs: 0, toMs: 4000, x: 4, z: 1 }] }, [
    chili,
    pepper,
  ]);
  const made = [];
  for (const [lines, labels] of [
    [alone, aloneLabels],
    [aloneP, alonePLabels],
    [two, twoLabels],
  ] as const) {
    const simulated = await simulate(lines, SIZE);
    made.push({
      lines,
      labels,
      simulated,
      looks: looksFor(simulated, trackTruth(labels, simulated)),
    });
  }
  return made;
}

describe('the clips of the offline evaluation', () => {
  it('reads the clip kind and the cat from the file name', () => {
    expect(clipOf('two-cats-1')).toEqual({ kind: 'two-cats', cat: null });
    expect(clipOf('alone-pepper-2')).toEqual({ kind: 'alone', cat: 'pepper' });
    expect(clipOf('my-home-locate-20261216-115256')).toBeNull();
  });

  it('checks a labels file and says what is wrong', () => {
    const good = labelsOf('two-cats-1', {}, [chili]);
    expect(parseLabels(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(() => parseLabels({ ...good, kind: 'cats' })).toThrow(/needs a "kind"/);
    expect(() => parseLabels({ ...good, kind: 'alone' })).toThrow(/needs its "cat"/);
    const outside = {
      ...good,
      frames: [{ ms: 0, boxes: [{ kind: 'cat', box: [0.9, 0, 0.2, 2], cat: null }] }],
    };
    expect(() => parseLabels(outside)).toThrow(/frame 0 box 0 has a box outside the picture/);
  });
});

describe('the phone, replayed for the evaluation', () => {
  it('cuts about one crop a second, taking turns between two cats', async () => {
    const { simulated } = (await clipsOf())[2] ?? {};
    if (!simulated) throw new Error('replayed');
    expect(simulated.crops.length).toBeGreaterThan(5);
    expect(new Set(simulated.crops.map(({ track }) => track)).size).toBe(2);
    const gaps = simulated.crops.slice(1).map(({ ms }, n) => ms - (simulated.crops[n]?.ms ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1000);
    for (const { crop, box: inside } of simulated.crops) {
      expect(crop.every((share) => share >= 0 && share <= 1)).toBe(true);
      expect(inside[2]).toBeGreaterThan(0.5);
    }
  });

  it('prefills the frames to label with the detector’s boxes, and makes the mask jobs from the labels', async () => {
    const { simulated, labels } = (await clipsOf())[2] ?? {};
    if (!simulated || !labels) throw new Error('replayed');
    const sheet = skeleton('two-cats-1', { kind: 'two-cats', cat: null }, simulated);
    expect(sheet.frames.map(({ ms }) => ms)).toEqual([1200, 3800, 6200, 8800]);
    expect(sheet.frames[0]?.boxes).toHaveLength(2);
    expect(sheet.frames[2]?.boxes).toEqual([]);
    const jobs = maskJobs(labels, simulated, SIZE);
    expect(jobs).toHaveLength(6);
    expect(jobs.map(({ ms }) => ms).slice(0, 2)).toEqual([1200, 1200]);
    expect(iou(jobs[0]?.labelled ?? [0, 0, 1, 1], box(chili.left(1200)))).toBeCloseTo(1, 9);
  });
});

describe('the scores', () => {
  it('tells which track is which cat from the labels, and the alone clips from their name', async () => {
    const [alone, , two] = await clipsOf();
    if (!alone || !two) throw new Error('replayed');
    expect([...trackTruth(alone.labels, alone.simulated).values()]).toEqual(['chili']);
    expect([...trackTruth(two.labels, two.simulated).values()].sort()).toEqual(['chili', 'pepper']);
  });

  it('scores an embedder that tells the cats apart as right, and enrols from the alone clips only', async () => {
    const clips: ClipLooks[] = await clipsOf();
    const { cats, used } = enrol(clips);
    expect(cats.map(({ actorId }) => actorId)).toEqual(['chili', 'pepper']);
    expect(used.size).toBe(20);
    const score = scoreEmbedder(MODEL, clips);
    expect(score.looks).toBeGreaterThan(10);
    expect(score.nearest).toBe(score.looks);
    expect(score.wrong).toBe(0);
    expect(score.right).toBeGreaterThan(0);
    expect(score.same).toBeGreaterThan(score.other ?? 1);
    expect(embeddersMarkdown([score]).join('\n')).toContain(`| ${MODEL} | `);
  });

  it('counts detection, placing, identity and returns, with no switch for cats told apart', async () => {
    const clips = await clipsOf();
    const two = clips[2];
    if (!two) throw new Error('replayed');
    const { cats } = enrol(clips);
    const named = await simulate(two.lines, SIZE, { looks: two.looks, cats });
    const row = acceptance(two.labels, two.simulated, named);
    expect(row.detected.cat).toEqual([6, 8]);
    expect(row.shownTracks).toBe(2);
    expect(row.positionErrors.length).toBeGreaterThan(10);
    expect(Math.max(...row.positionErrors.filter((error) => error < 1))).toBeLessThan(0.05);
    expect(row.switches).toBe(0);
    expect(row.namedWrong[0]).toBe(0);
    expect(row.returns.wrong).toBe(0);
    const text = acceptanceMarkdown([row]).join('\n');
    expect(text).toContain('| two-cats-1 | two-cats | 75 % of 8 |');
    expect(text).toContain('identity switches between two cats: 0');
    expect(masksMarkdown([0.9, 0.8, 0.5]).join('\n')).toContain('median 0.80');
  });
});

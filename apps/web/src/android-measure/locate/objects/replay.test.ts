import { describe, expect, it } from 'vitest';
import type { RecordingLine } from '../recording';
import { objectsMarkdown, replayObjects } from './replay';

const AGE_MS = 180;
const box: [number, number, number, number] = [0.4, 0.5, 0.2, 0.15];

const answer = (
  pictureMs: number,
  found: { name: string; x?: number; z?: number; score?: number }[],
): RecordingLine => ({
  t: pictureMs + AGE_MS,
  kind: 'objects',
  ageMs: AGE_MS,
  found: found.map(({ name, x, z, score = 0.7 }) => ({
    name,
    score,
    box,
    ...(x !== undefined &&
      z !== undefined && { at: { x, z, how: 'depth' as const, raised: false } }),
  })),
});

const frame = (t: number): RecordingLine => ({
  t,
  kind: 'frame',
  i: 1,
  pose: [],
  phase: 'located',
  plan: null,
});

function recording(): RecordingLine[] {
  const lines: RecordingLine[] = [frame(0)];
  for (let n = 0; n < 20; n++)
    lines.push(
      answer(1000 + n * 200, [
        { name: 'cat', x: 2 + n * 0.1, z: 1 },
        { name: 'dog', x: 6, z: 4 - n * 0.1 },
        { name: 'couch' },
      ]),
    );
  for (let n = 0; n < 20; n++) lines.push(answer(5000 + n * 200, [{ name: 'dog', x: 6, z: 2 }]));
  lines.push(answer(9000, [{ name: 'cat', x: 4.6, z: 1.3 }]));
  lines.push(
    answer(9200, [
      { name: 'cat', x: 4.7, z: 1.3 },
      { name: 'cat', x: 9, z: 9 },
    ]),
  );
  lines.push(answer(9400, [{ name: 'cat' }]));
  return lines;
}

describe('the tracks of a recording, replayed from its detector answers', () => {
  it('finds the animals of a recording with a known answer', () => {
    const replay = replayObjects(recording());
    expect(replay).toMatchObject({
      answers: 43,
      animals: 64,
      byDepth: 63,
      byFloor: 0,
      unplaced: 1,
      mostAtOnce: 2,
    });
    const [cat, dog, alarm] = replay.tracks;
    expect(replay.tracks).toHaveLength(3);
    expect(cat).toMatchObject({ id: 1, kind: 'pet', pictures: 22, lost: 1, returned: 1 });
    expect(cat?.fromS).toBeCloseTo(1, 5);
    expect(cat?.toS).toBeCloseTo(9.2, 5);
    expect(cat?.shownAfterS).toBeCloseTo(0.4, 5);
    expect(cat?.pathM).toBeGreaterThan(1.7);
    expect(dog).toMatchObject({ id: 2, pictures: 40, lost: 0, returned: 0 });
    expect(alarm).toMatchObject({ id: 3, pictures: 1, shownAfterS: null });
  });

  it('prints them as a table of numbers, with no class name', () => {
    const text = objectsMarkdown(replayObjects(recording()));
    expect(text).toContain(
      '- 43 detector answers with 64 boxes of animals: 63 placed (63 by depth, 0 of them off the floor; 0 by the floor under the box), 1 without a place',
    );
    expect(text).toContain('- 2 tracks shown, 2 at once at most; 1 seen too briefly to be shown');
    expect(text).toContain('| 3 | pet | 9.2 s | 9.2 s | 1 | never | 0 | 0 | 0.0 m |');
    expect(text).not.toMatch(/\bcat\b|\bdog\b|couch/);
  });

  it('says when a recording has no answers, or answers without places', () => {
    expect(objectsMarkdown(replayObjects([frame(0)]))).toContain(
      'this recording holds no detector answers',
    );
    const old = [frame(0), answer(1000, [{ name: 'cat' }]), answer(1200, [{ name: 'cat' }])];
    expect(objectsMarkdown(replayObjects(old))).toContain('no box has a place');
  });
});

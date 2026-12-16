import { describe, expect, it } from 'vitest';
import { Tracks, type Sighting } from './tracks';

const STEP_MS = 200;
const cat = (x: number, z: number, score = 0.7): Sighting => ({ kind: 'pet', x, z, score });

function run(tracks: Tracks, from: number, steps: number, at: (step: number) => Sighting[]) {
  let t = from;
  for (let step = 0; step < steps; step++) {
    tracks.update(t, at(step));
    t += STEP_MS;
  }
  return t;
}

const shown = (tracks: Tracks) => tracks.visible.map(({ id }) => id).sort();

describe('tracks of animals on the floor plan', () => {
  it('shows an animal only after it was seen three times', () => {
    const tracks = new Tracks();
    tracks.update(0, [cat(1, 1)]);
    tracks.update(200, [cat(1.02, 1)]);
    expect(tracks.visible).toEqual([]);
    tracks.update(400, [cat(1.04, 1)]);
    expect(shown(tracks)).toEqual([1]);
  });

  it('drops a single false alarm without ever showing it', () => {
    const tracks = new Tracks();
    tracks.update(0, [cat(3, 3)]);
    run(tracks, 200, 12, () => []);
    expect(tracks.all).toEqual([]);
  });

  it('never opens a track on a weak detection, but lets one continue a track', () => {
    const tracks = new Tracks();
    run(tracks, 0, 5, (step) => [cat(1 + step * 0.05, 1, 0.35)]);
    expect(tracks.all).toEqual([]);
    const t = run(tracks, 2000, 3, (step) => [cat(1 + step * 0.05, 1, 0.7)]);
    expect(shown(tracks)).toEqual([1]);
    tracks.update(t, [cat(1.2, 1, 0.32)]);
    expect(tracks.all).toHaveLength(1);
    expect(tracks.all[0]?.seenAt).toBe(t);
  });

  it('follows a walking animal and keeps one track for it', () => {
    const tracks = new Tracks();
    run(tracks, 0, 30, (step) => [cat(step * 0.2, 2)]);
    expect(tracks.all).toHaveLength(1);
    const [track] = tracks.all;
    expect(track?.x).toBeGreaterThan(5.4);
    expect(track?.vx).toBeGreaterThan(0.7);
    expect(track?.vx).toBeLessThan(1.3);
  });

  it('keeps two animals apart when their paths cross', () => {
    const tracks = new Tracks();
    run(tracks, 0, 25, (step) => [cat(step * 0.2, 0), cat(step * 0.2, 4.8 - step * 0.4)]);
    expect(tracks.all).toHaveLength(2);
    const [first, second] = [...tracks.all].sort((a, b) => a.id - b.id);
    expect(first?.z).toBeCloseTo(0, 1);
    expect(second?.z).toBeLessThan(-4);
    expect(shown(tracks)).toEqual([1, 2]);
  });

  it('holds a track through a short gap', () => {
    const tracks = new Tracks();
    const t = run(tracks, 0, 5, (step) => [cat(1 + step * 0.1, 1)]);
    const after = run(tracks, t, 8, () => []);
    expect(shown(tracks)).toEqual([1]);
    tracks.update(after, [cat(2.2, 1)]);
    expect(tracks.all).toHaveLength(1);
  });

  it('hides a track that is not seen for 2.5 s and brings it back under its number', () => {
    const tracks = new Tracks();
    const t = run(tracks, 0, 5, () => [cat(1, 1)]);
    const lost = run(tracks, t, 14, () => []);
    expect(tracks.visible).toEqual([]);
    expect(tracks.all[0]?.state).toBe('lost');
    tracks.update(lost + 5_000, [cat(2.5, 1.5)]);
    expect(shown(tracks)).toEqual([1]);
    expect(tracks.all[0]).toMatchObject({ x: 2.5, z: 1.5, vx: 0, vz: 0 });
  });

  it('opens a new track for an animal that appears far from a lost one', () => {
    const tracks = new Tracks();
    const t = run(tracks, 0, 5, () => [cat(1, 1)]);
    const lost = run(tracks, t, 14, () => []);
    run(tracks, lost + 1_000, 3, () => [cat(7, 6)]);
    expect(shown(tracks)).toEqual([2]);
    expect(tracks.all.map(({ state }) => state)).toEqual(['lost', 'visible']);
  });

  it('forgets a lost track after ten minutes', () => {
    const tracks = new Tracks();
    const t = run(tracks, 0, 5, () => [cat(1, 1)]);
    tracks.update(t + 10 * 60_000 + 3_000, []);
    tracks.update(t + 10 * 60_000 + 6_000, []);
    expect(tracks.all).toEqual([]);
  });

  it('never joins a person and an animal in one track', () => {
    const tracks = new Tracks();
    run(tracks, 0, 4, () => [cat(1, 1), { kind: 'person', x: 1.1, z: 1, score: 0.8 }]);
    expect(tracks.all.map(({ kind }) => kind).sort()).toEqual(['person', 'pet']);
  });
});

describe('two animals close together', () => {
  const vector = { model: 'dinov2-small-int8', values: [1, 0] };
  const look = { ...vector, coverage: 1, confidence: 1 };

  it('gives each sighting its nearest track, not the stronger detection the first pick', () => {
    const tracks = new Tracks();
    run(tracks, 0, 5, () => [cat(2, 2), cat(4, 2)]);
    const weak = cat(2.05, 2, 0.5);
    const strong = cat(2.8, 2, 0.9);
    tracks.update(1000, [weak, strong]);
    expect(tracks.of(weak)?.id).toBe(1);
    expect(tracks.of(weak)?.x).toBeCloseTo(2.025, 3);
    expect(tracks.of(strong)?.id).toBe(3);
  });

  it('calls a track crowded while another animal is within 0.8 m of it', () => {
    const tracks = new Tracks();
    run(tracks, 0, 4, () => [cat(1, 1), cat(1.5, 1), cat(4, 1)]);
    const [one, two, far] = tracks.all;
    if (!one || !two || !far) throw new Error('three tracks');
    expect([one, two, far].map((track) => tracks.crowded(track))).toEqual([true, true, false]);
  });

  it('drops the name of a track that comes back where another lost animal could be', () => {
    const tracks = new Tracks();
    tracks.know([{ actorId: 'chili', vectors: [vector] }]);
    const t = run(tracks, 0, 5, () => [cat(1, 1), cat(2, 1)]);
    const [named] = tracks.all;
    if (!named) throw new Error('tracked');
    for (let n = 0; n < 3; n++) tracks.keep(named.id, look);
    expect(tracks.named(named)).toBe('chili');
    const lost = run(tracks, t, 14, () => []);
    tracks.update(lost + 1000, [cat(1.4, 1)]);
    expect(named.state).toBe('visible');
    expect(named.claim).toBeNull();
    expect(tracks.doubted).toBe(1);
  });

  it('keeps the name of a track that comes back with no other animal near', () => {
    const tracks = new Tracks();
    tracks.know([{ actorId: 'chili', vectors: [vector] }]);
    const t = run(tracks, 0, 5, () => [cat(1, 1)]);
    const [named] = tracks.all;
    if (!named) throw new Error('tracked');
    for (let n = 0; n < 3; n++) tracks.keep(named.id, look);
    const lost = run(tracks, t, 14, () => []);
    tracks.update(lost + 1000, [cat(1.4, 1)]);
    expect(named.claim?.actorId).toBe('chili');
    expect(tracks.doubted).toBe(0);
  });
});

describe('a person', () => {
  it('gets no look and no name, also when an answer is said to be theirs', () => {
    const tracks = new Tracks();
    const vector = { model: 'dinov2-small-int8', values: [1, 0] };
    tracks.know([{ actorId: 'chili', vectors: [vector] }]);
    const seen = { kind: 'person' as const, x: 0, z: 0, score: 0.9 };
    for (let t = 0; t < 1000; t += 200) tracks.update(t, [{ ...seen }]);
    const [track] = tracks.visible;
    if (!track) throw new Error('the person is tracked');
    for (let n = 0; n < 5; n++) tracks.keep(track.id, { ...vector, coverage: 1, confidence: 1 });
    expect(track.looks).toEqual([]);
    expect(tracks.named(track)).toBeNull();
    expect(tracks.comparison).toEqual({ looks: 0, named: 0, alike: new Map() });
  });
});

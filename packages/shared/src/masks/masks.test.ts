import { describe, expect, it } from 'vitest';
import {
  Appearance,
  AppearanceRequest,
  KNOWN_CAT_VECTORS,
  MASKS_LIMITS,
  MASKS_PROBLEMS,
  MasksHealth,
  MasksProblem,
  StoredKnownCats,
} from '.';

const box = [0.1, 0.05, 0.8, 0.9];
const answer = {
  mask: {
    model: 'edgetam',
    width: 256,
    height: 256,
    png: 'iVBORw==',
    coverage: 0.4,
    confidence: 1,
  },
  vector: { model: 'dinov2-small-int8', values: [-1, 0, 1] },
};

describe('the request for a pet’s appearance', () => {
  it('holds one JPEG in base64 and says that it shows a pet', () => {
    expect(AppearanceRequest.safeParse({ category: 'pet', box, jpeg: '/9j/' }).success).toBe(true);
    for (const request of [
      { category: 'person', box, jpeg: '/9j/' },
      { category: 'robot', box, jpeg: '/9j/' },
      { box, jpeg: '/9j/' },
      { category: 'pet', jpeg: '/9j/' },
      { category: 'pet', box, jpeg: '' },
      { category: 'pet', box, jpeg: '/9j' },
      { category: 'pet', box, jpeg: '/9j/', cat: 'a name' },
    ])
      expect(AppearanceRequest.safeParse(request).success).toBe(false);
  });

  it('says where in the crop the pet is: a box with an area, inside the crop', () => {
    const asked = (inside: number[]) =>
      AppearanceRequest.safeParse({ category: 'pet', box: inside, jpeg: '/9j/' }).success;
    expect(asked([0, 0, 1, 1])).toBe(true);
    for (const wrong of [
      [0, 0, 0, 1],
      [0, 0, 1, 0],
      [0.3, 0, 0.8, 1],
      [0, 0.3, 1, 0.8],
      [-0.1, 0, 0.5, 0.5],
      [0, 0, 1],
    ])
      expect(asked(wrong)).toBe(false);
  });

  it('ends at the largest crop, and that still fits the largest body', () => {
    const most = 'A'.repeat(Math.ceil(MASKS_LIMITS.jpegBytes / 3) * 4);
    const request = { category: 'pet', box, jpeg: most };
    expect(AppearanceRequest.safeParse(request).success).toBe(true);
    expect(JSON.stringify(request).length).toBeLessThanOrEqual(MASKS_LIMITS.bodyBytes);
    expect(AppearanceRequest.safeParse({ ...request, jpeg: `${most}AAAA` }).success).toBe(false);
  });
});

describe('the answer', () => {
  it('names the models of the mask and of the vector, and nothing else', () => {
    expect(Appearance.parse(answer)).toEqual(answer);
    expect(Appearance.safeParse({ ...answer, crop: 'iVBORw==' }).success).toBe(false);
    const mask = (change: object) => ({ ...answer, mask: { ...answer.mask, ...change } });
    const vector = (change: object) => ({ ...answer, vector: { ...answer.vector, ...change } });
    for (const wrong of [
      mask({ coverage: 1.01 }),
      mask({ confidence: -0.01 }),
      mask({ width: 0 }),
      mask({ height: MASKS_LIMITS.mostSidePx + 1 }),
      mask({ model: 'Edge TAM' }),
      vector({ values: [] }),
      vector({ values: [1.01] }),
      vector({ values: Array.from({ length: 1025 }, () => 0) }),
    ])
      expect(Appearance.safeParse(wrong).success).toBe(false);
  });

  it('is a problem of a known kind when there is none', () => {
    for (const kind of MASKS_PROBLEMS)
      expect(MasksProblem.safeParse({ kind, message: 'why' }).success).toBe(true);
    expect(MasksProblem.safeParse({ kind: 'other', message: 'why' }).success).toBe(false);
    expect(MasksHealth.safeParse({ status: 'starting' }).success).toBe(true);
    expect(MasksHealth.safeParse({ status: 'down' }).success).toBe(false);
  });
});

describe('the cats a phone keeps', () => {
  const vector = { model: 'dinov2-small-int8', values: [1, 0] };
  const cat = { homeId: 'home-a', actorId: 'chili', name: 'Chili', vectors: [vector] };
  const ok = (value: unknown) => StoredKnownCats.safeParse({ v: 1, value }).success;

  it('are vectors with a name, and nothing that could be a picture', () => {
    expect(ok([])).toBe(true);
    expect(ok([cat, { ...cat, actorId: null }])).toBe(true);
    expect(ok([{ ...cat, jpeg: '/9j/' }])).toBe(false);
    expect(ok([{ ...cat, vectors: [{ ...vector, png: 'iVBORw==' }] }])).toBe(false);
    expect(StoredKnownCats.safeParse({ v: 2, value: [cat] }).success).toBe(false);
  });

  it('have one to twenty vectors each', () => {
    const many = (count: number) => [{ ...cat, vectors: Array(count).fill(vector) }];
    expect(ok(many(0))).toBe(false);
    expect(ok(many(KNOWN_CAT_VECTORS))).toBe(true);
    expect(ok(many(KNOWN_CAT_VECTORS + 1))).toBe(false);
  });
});

import { KNOWN_CAT_VECTORS } from '@my-home/shared/masks';
import { HomeId } from '@my-home/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ANOTHER, ENROL_LEAST, Enrolment } from './enrolment';
import { forgetCat, KNOWN_CATS_KEY, knownCats } from './known-cats';
import type { Look } from './tracks';

const home = HomeId.parse('home-a');
const chili = { id: 'chili', name: 'Chili' };
const pepper = { id: 'pepper', name: 'Pepper' };
const look = (degrees: number, model = 'dinov2-small-int8'): Look => {
  const angle = (degrees * Math.PI) / 180;
  return { model, values: [Math.cos(angle), Math.sin(angle)], coverage: 0.5, confidence: 1 };
};
const looks = (count: number, from = 0, model?: string) =>
  Array.from({ length: count }, (_, n) => look(from + n, model));

beforeEach(() => localStorage.clear());

describe('a cat the owner points out', () => {
  it('is offered after a few looks, and kept on the phone as vectors only', () => {
    const enrolment = new Enrolment(home, [chili]);
    expect(enrolment.offered(null)).toBe(false);
    expect(enrolment.offered(looks(ENROL_LEAST - 1))).toBe(false);
    expect(enrolment.learn(chili, looks(ENROL_LEAST - 1))).toBe(false);
    expect(knownCats()).toEqual([]);
    expect(enrolment.learn(chili, looks(ENROL_LEAST))).toBe(true);
    const [kept, ...more] = knownCats();
    expect(more).toEqual([]);
    expect(kept).toMatchObject({ homeId: home, actorId: 'chili', name: 'Chili' });
    expect(kept?.vectors).toHaveLength(ENROL_LEAST);
    expect(Object.keys(kept?.vectors[0] ?? {}).sort()).toEqual(['model', 'values']);
    expect(enrolment.known).toEqual([kept]);
    expect(enrolment.note).toBe(
      `Chili: ${ENROL_LEAST} looks kept on this phone; show it another cat too, to tell them apart`,
    );
    enrolment.learn(ANOTHER, looks(12));
    expect(enrolment.note).toBe('another cat: 12 looks kept on this phone');
  });

  it('learns more from new looks, never twice from the same, and keeps at most 20', () => {
    const enrolment = new Enrolment(home, [chili]);
    const seen = looks(12);
    expect(enrolment.learn(chili, seen)).toBe(true);
    expect(enrolment.offered(seen)).toBe(false);
    expect(enrolment.offered([...seen, ...looks(ENROL_LEAST - 1, 40)])).toBe(false);
    expect(enrolment.learn(chili, [...seen, ...looks(12, 40)])).toBe(true);
    expect(knownCats()[0]?.vectors).toHaveLength(KNOWN_CAT_VECTORS);
    expect(enrolment.report()).toEqual([
      { actorId: 'chili', name: 'Chili', kept: KNOWN_CAT_VECTORS, added: 24 },
    ]);
  });

  it('is known to the next session of the same home, and to no other', () => {
    new Enrolment(home, [chili, pepper]).learn(chili, looks(6));
    new Enrolment(home, [chili, pepper]).learn(pepper, looks(7, 90));
    expect(new Enrolment(home, [chili, pepper]).known.map(({ actorId }) => actorId)).toEqual([
      'chili',
      'pepper',
    ]);
    expect(new Enrolment(home, [pepper]).known).toHaveLength(1);
    expect(new Enrolment(HomeId.parse('home-b'), [chili, pepper]).known).toEqual([]);
  });

  it('starts again when the service has another model', () => {
    new Enrolment(home, [chili]).learn(chili, looks(8));
    new Enrolment(home, [chili]).learn(chili, looks(6, 0, 'another'));
    const vectors = knownCats()[0]?.vectors ?? [];
    expect(vectors).toHaveLength(6);
    expect(new Set(vectors.map(({ model }) => model))).toEqual(new Set(['another']));
  });

  it('can be another cat than the home’s: kept to compare with, without an id', () => {
    const enrolment = new Enrolment(home, [chili]);
    expect(enrolment.cats).toEqual([chili, ANOTHER]);
    expect(enrolment.learn(ANOTHER, looks(6))).toBe(true);
    expect(knownCats()).toMatchObject([{ actorId: null, name: 'another cat' }]);
    expect(new Enrolment(home, [chili]).known).toHaveLength(1);
    expect(new Enrolment(home, []).cats).toEqual([]);
  });

  it('can be forgotten alone', () => {
    new Enrolment(home, [chili, pepper]).learn(chili, looks(6));
    new Enrolment(home, [chili, pepper]).learn(pepper, looks(6));
    expect(forgetCat({ homeId: home, actorId: 'chili' })).toBe(true);
    expect(knownCats().map(({ actorId }) => actorId)).toEqual(['pepper']);
  });

  it('is said not to be kept when the phone’s storage refuses, and nobody is known', () => {
    const enrolment = new Enrolment(home, [chili]);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(enrolment.learn(chili, looks(6))).toBe(false);
    full.mockRestore();
    expect(enrolment.note).toBe('Chili could not be kept on this phone');
    expect(enrolment.known).toEqual([]);
    expect(enrolment.offered(looks(6))).toBe(true);
  });

  it('is nobody when what is stored cannot be read', () => {
    localStorage.setItem(KNOWN_CATS_KEY, '{"v":1,"value":[{"actorId":"chili"}]}');
    expect(new Enrolment(home, [chili]).known).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  AGREEING,
  ALIKE_KEPT,
  ALIKE_LEAST,
  alikeTo,
  claimOf,
  LATEST,
  LOOKS_LEAST,
  MARGIN,
  mostDifferent,
} from './identity';

const model = 'dinov2-small-int8';
const at = (degrees: number, by = model) => {
  const angle = (degrees * Math.PI) / 180;
  return { model: by, values: [Math.cos(angle), Math.sin(angle)] };
};
const angleOf = (value: number) => (Math.acos(value) * 180) / Math.PI;
const cat = (actorId: string, ...degrees: number[]) => ({
  actorId,
  vectors: degrees.map((angle) => at(angle)),
});
const looks = (degrees: number, count = LOOKS_LEAST) =>
  Array.from({ length: count }, () => at(degrees));

describe('how alike a look is to a cat', () => {
  it('is the mean of the three vectors nearest to it, so one odd vector decides nothing', () => {
    expect(alikeTo(at(0), [at(0), at(0), at(0), at(90), at(180)])).toBeCloseTo(1);
    expect(alikeTo(at(0), [at(0), at(90), at(90), at(90)])).toBeCloseTo(1 / 3);
    expect(alikeTo(at(0), [at(60)])).toBeCloseTo(0.5);
  });

  it('is unknown without a vector of the same model', () => {
    expect(alikeTo(at(0), [])).toBeNull();
    expect(alikeTo(at(0), [at(0, 'another')])).toBeNull();
  });
});

describe('which cat an animal is', () => {
  it('is said only after several looks', () => {
    const cats = [cat('chili', 0)];
    expect(claimOf(looks(0, LOOKS_LEAST - 1), cats)).toBeNull();
    expect(claimOf(looks(0), cats)).toMatchObject({ actorId: 'chili' });
    expect(claimOf(looks(0), [])).toBeNull();
    expect(claimOf(looks(0), [{ actorId: 'chili', vectors: [at(0, 'another')] }])).toBeNull();
  });

  it('is left open when the animal is not alike enough to the only cat known', () => {
    const cats = [cat('chili', 0)];
    const edge = angleOf(ALIKE_LEAST);
    expect(claimOf(looks(edge - 1), cats)?.alike).toBeGreaterThanOrEqual(ALIKE_LEAST);
    expect(claimOf(looks(edge + 1), cats)).toBeNull();
    expect(claimOf(looks(120), cats)).toBeNull();
  });

  it('is said after one look clearly nearer one of two cats, and left open when two are about as near', () => {
    const cats = [cat('chili', 0), cat('pepper', 40)];
    expect(claimOf([at(0)], cats)).toMatchObject({ actorId: 'chili' });
    expect(claimOf([at(40)], cats)).toMatchObject({ actorId: 'pepper' });
    expect(claimOf(looks(20), cats)).toBeNull();
    const apart = (angle: number) =>
      Math.cos((angle * Math.PI) / 180) - Math.cos(((40 - angle) * Math.PI) / 180);
    const angle = [...Array(21).keys()].find((degrees) => apart(degrees) < MARGIN) ?? 0;
    expect(angle).toBeGreaterThan(0);
    expect(claimOf([at(angle - 1)], cats)).not.toBeNull();
    expect(claimOf([at(angle)], cats)).toBeNull();
    expect(claimOf([at(angle), at(40 - angle)], cats)).toBeNull();
  });

  it('is said when the latest three looks are all nearer one of two cats, however little', () => {
    const cats = [cat('chili', 0), cat('pepper', 40)];
    expect(claimOf(looks(18, AGREEING), cats)).toMatchObject({ actorId: 'chili' });
    expect(claimOf(looks(22, AGREEING - 1), cats)).toBeNull();
    expect(claimOf([at(18), at(22), at(18)], cats)).toBeNull();
    expect(claimOf([...looks(22, 2), ...looks(18, AGREEING)], cats)).toMatchObject({
      actorId: 'chili',
    });
  });

  it('is left open for an animal that is more like another cat, one without a name', () => {
    const other = { actorId: null, vectors: [at(30)] };
    expect(claimOf(looks(30), [cat('chili', 0)])).toMatchObject({ actorId: 'chili' });
    expect(claimOf(looks(30), [cat('chili', 0), other])).toBeNull();
    expect(claimOf(looks(-10), [cat('chili', 0), other])).toMatchObject({ actorId: 'chili' });
  });

  it('goes by the latest looks, so a wrong name is taken back', () => {
    const cats = [cat('chili', 0), cat('pepper', 90)];
    const seen = [...looks(0, 10), ...looks(90, LATEST)];
    expect(claimOf(seen, cats, 'chili')).toMatchObject({ actorId: 'pepper' });
    expect(claimOf([...looks(0, 10), ...looks(180, LATEST)], cats, 'chili')).toBeNull();
  });

  it('is kept a little longer than it is given, so the name does not flicker', () => {
    const cats = [cat('chili', 0)];
    const between = angleOf((ALIKE_LEAST + ALIKE_KEPT) / 2);
    expect(claimOf(looks(between), cats)).toBeNull();
    expect(claimOf(looks(between), cats, 'pepper')).toBeNull();
    expect(claimOf(looks(between), cats, 'chili')).toMatchObject({ actorId: 'chili' });
    expect(claimOf(looks(angleOf(ALIKE_KEPT) + 1), cats, 'chili')).toBeNull();
  });
});

describe('the vectors kept of a cat', () => {
  it('are the most different ones: of the two most alike the older goes', () => {
    const vectors = [at(0), at(50), at(51), at(120)];
    expect(mostDifferent(vectors, 4)).toEqual(vectors);
    expect(mostDifferent(vectors, 3)).toEqual([at(0), at(51), at(120)]);
    expect(mostDifferent(vectors, 2)).toEqual([at(51), at(120)]);
  });
});

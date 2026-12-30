import { catalog, defaultParams, Opening, type ParamValues } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { windowParts } from '../catalog/openings/window';
import { openingContext } from './pieces';

const close = (value: number): unknown => expect.closeTo(value, 9);

const metres = (value: number) => ({ value, source: 'estimated-from-photo' as const });
const opening = (id: string, typeId: string, offset: number, width: number) =>
  Opening.parse({
    id,
    name: id,
    typeId,
    wallId: 'wall',
    type: typeId.startsWith('door') ? 'door' : 'window',
    offset: metres(offset),
    width: metres(width),
    height: metres(typeId.startsWith('door') ? 2 : 0.8),
    sill: metres(typeId.startsWith('door') ? 0 : 1),
  });

const curtained = opening('curtained', 'window.tilt-turn', 1, 0.9);
const door = opening('door', 'door.interior', 2.1, 0.8);
const bare = opening('bare', 'window.tilt-turn', 2.1, 0.9);
const neighbour = opening('neighbour', 'window.tilt-turn', 2.1, 0.9);
const farther = opening('farther', 'window.tilt-turn', 2.3, 0.9);
const curtain = { curtain: 'left' };
const nowhere = () => undefined;
const contextBeside = (next: Opening, overrides: Map<string, ParamValues>) =>
  openingContext(curtained, 0.36, 1, () => nowhere, [curtained, next], overrides);
const rodsOf = (overrides: Map<string, ParamValues>, next: Opening) => {
  const type = catalog.get('window.tilt-turn');
  if (!type) throw new Error('no window type');
  const values = { ...defaultParams(type), ...curtain };
  return windowParts('window.tilt-turn', values, contextBeside(next, overrides)).filter(
    (p) => p.role === 'curtain' && p.shape === 'cylinder',
  );
};

describe('the pier of a curtained window', () => {
  it('shares its rod only with a neighbour that hangs a curtain', () => {
    const both = new Map([
      ['curtained', curtain],
      ['neighbour', curtain],
    ]);
    expect(contextBeside(neighbour, both).pier).toEqual({
      after: close(0.1),
      rodAfter: true,
    });
    expect(rodsOf(both, neighbour)).toHaveLength(2);
  });

  it.each([
    ['a door', door],
    ['a window without a curtain', bare],
  ])('caps its rod beside %s', (_, next) => {
    const one = new Map([['curtained', curtain]]);
    expect(contextBeside(next, one).pier).toEqual({ after: close(0.1) });
    expect(rodsOf(one, next)).toHaveLength(3);
  });

  it("caps its rod where the neighbour's rod stops short of the pier's middle", () => {
    const short = new Map<string, ParamValues>([
      ['curtained', curtain],
      ['farther', { ...curtain, curtainRodReach: 0.1 }],
    ]);
    expect(contextBeside(farther, short).pier).toEqual({ after: close(0.2) });
    expect(rodsOf(short, farther)).toHaveLength(3);
    const long = new Map<string, ParamValues>([
      ['curtained', curtain],
      ['farther', { ...curtain, curtainRodReach: 0.25 }],
    ]);
    expect(contextBeside(farther, long).pier).toEqual({
      after: close(0.2),
      rodAfter: true,
    });
    expect(rodsOf(long, farther)).toHaveLength(2);
  });

  type Side = { reach: number } | 'bare' | 'door';
  const pairing = (gap: number, a: Side, b: Side) => {
    const left = opening('left', 'window.tilt-turn', 1, 0.9);
    const right = opening(
      'right',
      b === 'door' ? 'door.interior' : 'window.tilt-turn',
      1.9 + gap,
      0.9,
    );
    const params = (side: Side): ParamValues | undefined =>
      typeof side === 'object' ? { curtain: 'left', curtainRodReach: side.reach } : undefined;
    const overrides = new Map<string, ParamValues>();
    const [pa, pb] = [params(a), params(b)];
    if (pa) overrides.set('left', pa);
    if (pb) overrides.set('right', pb);
    const type = catalog.get('window.tilt-turn');
    if (!type) throw new Error('no window type');
    const capsOf = (o: Opening, own: ParamValues) => {
      const ctx = openingContext(o, 0.36, 1, () => nowhere, [left, right], overrides);
      const parts = windowParts('window.tilt-turn', { ...defaultParams(type), ...own }, ctx);
      return parts.filter((p) => p.role === 'curtain' && p.shape === 'cylinder').length - 1;
    };
    return [pa && capsOf(left, pa), pb && capsOf(right, pb)];
  };

  it.each([
    ['both rods reach the middle', 0.4, { reach: 0.25 }, { reach: 0.2 }, [1, 1]],
    ['only the left one reaches it', 0.4, { reach: 0.25 }, { reach: 0.1 }, [2, 2]],
    ['only the right one reaches it', 0.4, { reach: 0.1 }, { reach: 0.25 }, [2, 2]],
    ['neither, the neighbour far away', 1.2, { reach: 0.25 }, { reach: 0.25 }, [2, 2]],
    ['the neighbour is a window without a curtain', 0.2, { reach: 0.25 }, 'bare', [2, undefined]],
    ['the neighbour is a door', 0.2, { reach: 0.25 }, 'door', [2, undefined]],
  ] as const)('shares a rod end only when both rods reach the pier: %s', (_, gap, a, b, caps) => {
    expect(pairing(gap, a, b)).toEqual(caps);
  });
});

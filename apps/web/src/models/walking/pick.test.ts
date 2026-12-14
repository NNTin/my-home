import { describe, expect, it } from 'vitest';
import { twoRooms } from '../../test/navWorld';
import { buildNav } from './nav';
import { pickNode } from './pick';

const nav = buildNav(twoRooms());
const down = (x: number, z: number) => ({ origin: [x, 5, z], direction: [0, -1, 0] }) as const;

describe('picking where a cat should go', () => {
  it('is the floor under the pointer', () => {
    expect(nav.nodes[pickNode(nav, down(2.05, 2.05)) ?? -1]).toMatchObject({ kind: 'floor', y: 0 });
  });

  it('is the top of the furniture under the pointer, not the floor behind it', () => {
    expect(nav.nodes[pickNode(nav, down(1.35, 1.35)) ?? -1]).toMatchObject({ kind: 'top', y: 0.7 });
    const slanted = { origin: [1.35, 1.7, 0.35], direction: [0, -1, 1] } as const;
    expect(nav.nodes[pickNode(nav, slanted) ?? -1]).toMatchObject({ kind: 'top', y: 0.7 });
  });

  it('is the nearest free floor when the pointer is on something a cat cannot stand on', () => {
    const near = nav.nodes[pickNode(nav, down(4, 0.9)) ?? -1];
    expect(near).toMatchObject({ kind: 'floor', y: 0 });
    expect(pickNode(nav, down(2.8, 0.5))).toBeUndefined();
  });

  it('is the upper floor where there is one, unless that level is hidden', () => {
    expect(nav.nodes[pickNode(nav, down(7.55, 0.75)) ?? -1]).toMatchObject({
      y: 1,
      levelId: 'high',
    });
    const lower = pickNode(nav, down(7.55, 0.75), (levelId) => levelId !== 'high');
    expect(nav.nodes[lower ?? -1]).toMatchObject({ y: 0, levelId: 'low' });
  });

  it('is nothing for a ray along the floor, away from it, or outside the home', () => {
    expect(pickNode(nav, { origin: [2, 1, 2], direction: [1, 0, 0] })).toBeUndefined();
    expect(pickNode(nav, { origin: [2, 5, 2], direction: [0, 1, 0] })).toBeUndefined();
    expect(pickNode(nav, down(20, 20))).toBeUndefined();
  });
});

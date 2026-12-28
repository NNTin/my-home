import { LevelId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import type { Part } from '../catalog/types';
import { lampsShown, type LampRoom } from './lamps';

const room = (id: string, x0: number, x1: number): LampRoom => ({
  id,
  levelId: LevelId.parse('level'),
  outline: [
    [x0, 0],
    [x1, 0],
    [x1, 4],
    [x0, 4],
  ],
  floor: 0,
  ceiling: 2.5,
});
const rooms = [room('a', 0, 4), room('b', 4, 8)];

const part = (role: Part['role'], material: Part['material']): Part => ({
  shape: 'box',
  center: [0, 0, 0],
  size: [0.1, 0.1, 0.1],
  rotationY: 0,
  color: '#ffad59',
  role,
  ...(material && { material }),
});

const lens = part('glass', { glow: 2.5, lamp: true });
const screen = part('detail', { glow: 1 });
const body = part('body', undefined);

const piece = (id: string, x: number) => ({
  id,
  position: [x, 2.4, 2] as [number, number, number],
  rotationY: 0,
  emitters: [
    {
      position: [0, -0.25, 0] as [number, number, number],
      color: '#ffad59',
      intensity: 125,
      range: 6,
    },
  ],
  parts: [body, lens, screen],
});

describe('the lamps shown in a room switched off', () => {
  const items = [piece('kitchen', 2), piece('living', 6)];

  it('keeps every piece as it is while every room is lit', () => {
    expect(lampsShown(items, rooms, new Set())).toBe(items);
  });

  it('takes the glow off the lamp parts of the pieces in a room switched off, and nothing else', () => {
    const [off, lit] = lampsShown(items, rooms, new Set(['a']));
    expect(lit).toBe(items[1]);
    expect(off?.parts[0]).toBe(body);
    expect(off?.parts[1]?.material).toEqual({ lamp: true });
    expect(off?.parts[2]).toBe(screen);
  });

  it('gives a dark piece the same parts each time, so its meshes are not built again', () => {
    const first = lampsShown(items, rooms, new Set(['a']))[0];
    const again = lampsShown(items, rooms, new Set(['a', 'b']))[0];
    expect(again?.parts).toBe(first?.parts);
  });
});

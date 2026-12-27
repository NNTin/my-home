import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, lathe, numberParam, shade } from '../../parts';
import type { DimensionLine, Part } from '../../types';
import { definePiece } from '../../types';
import { bushProfile } from '../../garden/plants';
import { sizeOf } from '../size';

const FOOT = 0.8;
const PEDESTAL = 0.05;
const POST = 0.04;

const plain = (part: Part): Part => ({ ...part, material: LACQUER });

interface Layout {
  r: number;
  h: number;
  stand: number;
  top: number;
  pot: number;
  soil: number;
  wall: number;
  plant: number;
  across: number;
}

function layoutOf(values: ParamValues): Layout {
  const { width, height: h } = sizeOf(values);
  const r = width / 2;
  const stand = Math.min(numberParam(values, 'stand'), h / 2);
  const pot = Math.min(numberParam(values, 'potHeight'), (h - stand) * 0.6);
  const soil = stand + pot - Math.min(0.02, pot * 0.2);
  const wall = Math.min(0.01, r * 0.2);
  const spread = numberParam(values, 'spread');
  const across = values.shape === 'cactus' ? Math.min(spread, 1.8 * (r - wall)) : spread;
  return { r, h, stand, top: stand + pot, pot, soil, wall, plant: h - soil, across };
}

function potProfile({ r, pot, wall, soil, stand }: Layout): Vec2[] {
  const inner = r - wall;
  const level = soil - stand;
  return [
    [0, 0],
    [r * FOOT, 0],
    [r * FOOT, 0],
    [r, pot],
    [r, pot],
    [inner, pot],
    [inner, pot],
    [inner, level],
    [0, level],
  ];
}

function standParts(l: Layout, color: string): Part[] {
  if (l.stand <= 0) return [];
  const across = 2 * l.r;
  if (l.stand < PEDESTAL)
    return [plain(cylinder([0, l.stand / 2, 0], across, l.stand, color, 'body'))];
  const board = 0.02;
  const foot = 0.015;
  return [
    plain(cylinder([0, foot / 2, 0], across, foot, color, 'body')),
    plain(
      cylinder([0, (foot + l.stand - board) / 2, 0], POST, l.stand - board - foot, color, 'body'),
    ),
    plain(cylinder([0, l.stand - board / 2, 0], across, board, color, 'body')),
  ];
}

function upright(radius: number, height: number): Vec2[] {
  return [
    [0, 0],
    [radius * 0.35, 0],
    [radius * 0.75, height * 0.5],
    [radius, height * 0.9],
    [radius * 0.55, height],
    [0, height],
  ];
}

function column(radius: number, height: number): Vec2[] {
  const dome = Math.min(radius, height / 2);
  return [
    [0, 0],
    [radius, 0],
    [radius, height - dome],
    [radius * 0.7, height - dome * 0.3],
    [0, height],
  ];
}

type Plant = (l: Layout, leaves: string) => Part[];

const grown =
  (profile: (radius: number, height: number) => Vec2[]): Plant =>
  (l, leaves) => [lathe([0, l.soil, 0], profile(l.across / 2, l.plant), leaves, 'body', LACQUER)];

const tree: Plant = (l, leaves) => {
  const crown = l.plant * 0.7;
  const stem = Math.min(0.025, l.r * 0.3);
  return [
    plain(
      cylinder(
        [0, l.soil + (l.plant - crown) * 0.75, 0],
        stem,
        (l.plant - crown) * 1.5,
        shade(leaves, -0.45),
        'detail',
      ),
    ),
    lathe([0, l.h - crown, 0], bushProfile(l.across / 2, crown, 0.3), leaves, 'body', LACQUER),
  ];
};

const bush = grown((radius, height) => bushProfile(radius, height));
const PLANTS: Record<string, Plant> = {
  bush,
  upright: grown(upright),
  cactus: grown(column),
  tree,
};

const plantParts = (l: Layout, leaves: string, values: ParamValues) =>
  (PLANTS[String(values.shape)] ?? bush)(l, leaves);

export default definePiece({
  id: 'furniture.house-plant',
  parts: (values) => {
    const l = layoutOf(values);
    const pot = colorParam(values, 'potColor');
    return [
      ...standParts(l, colorParam(values, 'standColor')),
      lathe([0, l.stand, 0], potProfile(l), pot, 'body', LACQUER),
      plain(cylinder([0, l.soil + 0.0025, 0], 2 * (l.r - l.wall), 0.005, '#3b2f27', 'detail')),
      ...plantParts(l, colorParam(values, 'leafColor'), values),
    ];
  },
  dimensions: (values) => {
    const l = layoutOf(values);
    const lines: DimensionLine[] = [
      dimension([-l.r, l.top, l.r], [l.r, l.top, l.r], 2 * l.r, 'Pot diameter'),
      dimension([l.r, l.stand, 0], [l.r, l.top, 0], l.pot, 'Pot height'),
      dimension([0, 0, 0], [0, l.h, 0], l.h, 'Height'),
      dimension(
        [-l.across / 2, l.soil + l.plant * 0.5, 0],
        [l.across / 2, l.soil + l.plant * 0.5, 0],
        l.across,
        'Leaf spread',
      ),
    ];
    if (l.stand > 0) lines.push(dimension([l.r, 0, 0], [l.r, l.stand, 0], l.stand, 'Stand height'));
    return lines;
  },
});

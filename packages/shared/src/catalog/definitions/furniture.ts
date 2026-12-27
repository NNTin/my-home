import type { ParamValues } from '../params';
import { defineType, type PlanPiece } from '../types';
import { armchair, bed, chestOfDrawers, floorLamp, wardrobe } from './bed-room';
import { displayCabinet } from './display-cabinet';
import { desk } from './work-room';
import { angle, choice, color, count, fixedLength, fraction, length } from './specs';

export const CHAIR_SEAT = 0.46;

export const sofa = defineType({
  id: 'furniture.sofa',
  kind: 'furniture',
  family: 'furniture',
  name: 'Sofa',
  icon: '🛋️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#5b7a99'),
    width: length(2.0, 1.2, 3.2),
    depth: fixedLength(0.9),
    height: fixedLength(0.85),
  },
  texture: 'The upholstery',
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const table = defineType({
  id: 'furniture.table',
  kind: 'furniture',
  family: 'furniture',
  name: 'Round table',
  icon: '⭕',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b08a5e'),
    diameter: length(1.1, 0.6, 1.6),
    height: fixedLength(0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

export const chair = defineType({
  id: 'furniture.chair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Chair',
  icon: '🪑',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#9c7148'),
    style: choice(['dining', 'shell', 'round']),
    width: fixedLength(0.45),
    depth: fixedLength(0.5),
    height: fixedLength(0.9),
    seat: fixedLength(CHAIR_SEAT),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  sharesSpaceWith: [
    { with: 'furniture.dining-table' },
    { with: 'furniture.table' },
    { with: 'furniture.desk' },
  ],
});

export const shoeCabinet = defineType({
  id: 'furniture.shoe-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Shoe cabinet',
  icon: '👟',
  category: 'Corridor',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#f1f1ee'),
    width: length(0.6, 0.4, 1.2),
    height: length(0.9, 0.5, 1.4),
    depth: length(0.35, 0.2, 0.45),
    doors: count(2, 1, 3),
    shelf: fixedLength(0.15),
    handleColor: color('#9a9a9a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.02 },
});

export const storageShelf = defineType({
  id: 'furniture.storage-shelf',
  kind: 'furniture',
  family: 'furniture',
  name: 'Storage shelf with bins',
  icon: '🧺',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#d6b98c'),
    binColor: color('#f3f3f0'),
    width: length(0.99, 0.45, 1.5),
    height: length(0.94, 0.5, 1.5),
    depth: length(0.44, 0.3, 0.5),
    columns: count(3, 1, 4),
    rows: count(3, 1, 5),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    clearance: 0.0125,
  },
});

export const diningTable = defineType({
  id: 'furniture.dining-table',
  kind: 'furniture',
  family: 'furniture',
  name: 'Dining table',
  icon: '🍽️',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#c9a77c'),
    legColor: color('#2b2b2b'),
    legs: choice(['corner', 'frames']),
    width: length(1.6, 0.8, 2.4),
    depth: length(0.9, 0.6, 1.2),
    height: fixedLength(0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const shoeRack = defineType({
  id: 'furniture.shoe-rack',
  kind: 'furniture',
  family: 'furniture',
  name: 'Shoe rack',
  icon: '🥾',
  category: 'Corridor',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#f1f1ee'),
    barColor: color('#c9cbcd'),
    width: length(0.9, 0.4, 1.4),
    depth: length(0.3, 0.2, 0.4),
    height: length(0.4, 0.2, 0.9),
    tiers: count(2, 1, 4),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const rug = defineType({
  id: 'furniture.rug',
  kind: 'furniture',
  family: 'furniture',
  name: 'Rug or mat',
  icon: '🟫',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#3a3a3a'),
    borderColor: color('#262626'),
    width: length(0.8, 0.4, 4.0),
    depth: length(0.5, 0.3, 3.0),
    height: fixedLength(0.012),
  },
  texture: 'The field inside the border',
  snapping: { wall: 'none' },
  footprint: 'none',
});

const num = (values: ParamValues, key: string) => Number(values[key]);

export const CORNER_SOFA = {
  seatDepth: 1.06,
  arm: 0.26,
  seat: 0.45,
  armTop: 0.63,
  pullOut: 0.69,
  platform: 0.38,
};

export function cornerSofaLayout(values: ParamValues) {
  const { seatDepth, arm, pullOut } = CORNER_SOFA;
  const [w, l, chaise] = [num(values, 'width'), num(values, 'depth'), num(values, 'chaiseWidth')];
  const side = values.chaise === 'right' ? 1 : -1;
  const reach = Math.min(seatDepth + pullOut * num(values, 'pullOut'), l);
  return { w, l, chaise, arm, side, seatDepth, reach, bed: reach - seatDepth >= 0.1 };
}

export const cornerSofa = defineType({
  id: 'furniture.corner-sofa',
  kind: 'furniture',
  family: 'furniture',
  name: 'Corner sofa',
  icon: '🛋️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#463c38'),
    width: length(2.72, 2.2, 3.4),
    depth: length(1.75, 1.5, 2.2),
    chaiseWidth: length(0.89, 0.7, 1.1),
    chaise: choice(['left', 'right']),
    pullOut: fraction(0),
    height: fixedLength(0.9),
    seat: fixedLength(CORNER_SOFA.seat),
    footColor: color('#c9ccd0', 'design'),
  },
  texture: 'The upholstery',
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  plan: (values): PlanPiece[] => {
    const { w, l, chaise, arm, side, seatDepth, reach, bed } = cornerSofaLayout(values);
    const h = num(values, 'height');
    const pieces: PlanPiece[] = [
      { center: [0, -l / 2 + seatDepth / 2], rotationY: 0, width: w, depth: seatDepth, height: h },
      {
        center: [side * (w / 2 - chaise / 2), seatDepth / 2],
        rotationY: 0,
        width: chaise,
        depth: l - seatDepth,
        height: CORNER_SOFA.seat,
      },
    ];
    if (bed) {
      const across = w - chaise - arm;
      pieces.push({
        center: [side * (across / 2 + arm - w / 2), -l / 2 + (seatDepth + reach) / 2],
        rotationY: 0,
        width: across,
        depth: reach - seatDepth,
        height: CORNER_SOFA.platform,
      });
    }
    return pieces;
  },
});

export const tvLowboard = defineType({
  id: 'furniture.tv-lowboard',
  kind: 'furniture',
  family: 'furniture',
  name: 'TV lowboard',
  icon: '📺',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8e6a3e'),
    width: length(1.78, 1.2, 2.2),
    depth: length(0.36, 0.3, 0.5),
    height: length(0.33, 0.25, 0.6),
    bay: length(0.58, 0.3, 0.8),
    baySide: choice(['left', 'right']),
    handleColor: color('#1c1c1c', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03 },
});

export const COFFEE_TABLES = {
  shelf: 0.12,
};

export const coffeeTablePair = defineType({
  id: 'furniture.coffee-table-pair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Nesting coffee tables',
  icon: '🔲',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#2b2725'),
    width: length(0.9, 0.6, 1.2),
    depth: length(0.4, 0.3, 0.6),
    height: fixedLength(0.38),
    sideWidth: length(0.5, 0.4, 0.7),
    sideDepth: length(0.5, 0.4, 0.7),
    sideHeight: fixedLength(0.44),
    sideX: length(-0.8, -2, 2),
    sideZ: length(0, -2, 2),
    sideTurn: angle(0),
    glassColor: color('#c7d0d3', 'design'),
    shelfColor: color('#2f2a27', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  plan: (values): PlanPiece[] => [
    {
      center: [0, 0],
      rotationY: 0,
      width: num(values, 'width'),
      depth: num(values, 'depth'),
      height: num(values, 'height'),
    },
    {
      center: [num(values, 'sideX'), num(values, 'sideZ')],
      rotationY: (num(values, 'sideTurn') * Math.PI) / 180,
      width: num(values, 'sideWidth'),
      depth: num(values, 'sideDepth'),
      height: num(values, 'sideHeight'),
    },
  ],
  loose: { piece: 1, x: 'sideX', z: 'sideZ', turn: 'sideTurn' },
});

export const furniture = [
  bed,
  sofa,
  table,
  diningTable,
  chair,
  wardrobe,
  chestOfDrawers,
  armchair,
  floorLamp,
  desk,
  shoeCabinet,
  shoeRack,
  storageShelf,
  rug,
  cornerSofa,
  tvLowboard,
  coffeeTablePair,
  displayCabinet,
];

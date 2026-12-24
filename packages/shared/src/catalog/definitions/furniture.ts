import type { ParamValues } from '../params';
import { defineType, type PlanPiece } from '../types';
import { displayCabinet } from './display-cabinet';
import { desk } from './work-room';
import { angle, choice, color, count, fixedLength, fraction, length } from './specs';

export const CHAIR_SEAT = 0.46;

export const bed = defineType({
  id: 'furniture.bed',
  kind: 'furniture',
  family: 'furniture',
  name: 'Bed',
  description: 'Double bed; the headboard is its back.',
  icon: '🛏️',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#8a6a4a'),
    width: length('Width', 1.6, 0.8, 2.2),
    length: length('Length', 2.0, 1.9, 2.2),
    height: fixedLength('Height', 0.5),
    mattressColor: color('Mattress colour', '#f2efe8', 'design'),
    pillowColor: color('Pillow colour', '#ffffff', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.4, why: 'The headboard and the pillows are above the mattress.' },
});

export const sofa = defineType({
  id: 'furniture.sofa',
  kind: 'furniture',
  family: 'furniture',
  name: 'Sofa',
  description: 'Three-seater; the backrest is its back.',
  icon: '🛋️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#5b7a99'),
    width: length('Width', 2.0, 1.2, 3.2),
    depth: fixedLength('Depth', 0.9),
    height: fixedLength('Height', 0.85),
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
  description: 'Round dining table on a single leg.',
  icon: '⭕',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#b08a5e'),
    diameter: length('Diameter', 1.1, 0.6, 1.6),
    height: fixedLength('Height', 0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

export const chair = defineType({
  id: 'furniture.chair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Chair',
  description:
    'Wooden dining chair, upholstered shell chair on four splayed legs, or round chair on four bent legs; the backrest is its back.',
  icon: '🪑',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#9c7148'),
    style: choice('Style', {
      dining: 'Wooden dining chair',
      shell: 'Upholstered shell on splayed legs',
      round: 'Round seat and back on bent legs',
    }),
    width: fixedLength('Width', 0.45),
    depth: fixedLength('Depth', 0.5),
    height: fixedLength('Height', 0.9),
    seat: fixedLength('Seat height', CHAIR_SEAT),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  sharesSpaceWith: [
    { with: 'furniture.dining-table', why: 'A chair is pushed in under the table top.' },
    { with: 'furniture.table', why: 'A chair is pushed in under the table top.' },
    { with: 'furniture.desk', why: 'A chair is pushed in under the desk.' },
  ],
});

export const wardrobe = defineType({
  id: 'furniture.wardrobe',
  kind: 'furniture',
  family: 'furniture',
  name: 'Wardrobe',
  description: 'Two-door wardrobe; stands with its back to a wall.',
  icon: '🚪',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#d9cbb3'),
    width: length('Width', 1.2, 0.5, 3.0),
    height: length('Height', 2.0, 1.6, 2.6),
    depth: length('Depth', 0.6, 0.35, 0.65),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.026, why: 'The door handles.' },
});

export const shoeCabinet = defineType({
  id: 'furniture.shoe-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Shoe cabinet',
  description: 'Low cabinet with doors over an open shelf; stands with its back to a wall.',
  icon: '👟',
  category: 'Corridor',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#f1f1ee'),
    width: length('Width', 0.6, 0.4, 1.2),
    height: length('Height', 0.9, 0.5, 1.4),
    depth: length('Depth', 0.35, 0.2, 0.45),
    doors: count('Doors', 2, 1, 3),
    shelf: fixedLength('Open shelf height', 0.15),
    handleColor: color('Handle colour', '#9a9a9a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.02, why: 'The door knobs.' },
});

export const storageShelf = defineType({
  id: 'furniture.storage-shelf',
  kind: 'furniture',
  family: 'furniture',
  name: 'Storage shelf with bins',
  description: 'Open wooden frame holding rows and columns of pull-out bins.',
  icon: '🧺',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Frame colour', '#d6b98c'),
    binColor: color('Bin colour', '#f3f3f0'),
    width: length('Width', 0.99, 0.45, 1.5),
    height: length('Height', 0.94, 0.5, 1.5),
    depth: length('Depth', 0.44, 0.3, 0.5),
    columns: count('Columns', 3, 1, 4),
    rows: count('Rows', 3, 1, 5),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    clearance: 0.0125,
    why: 'A bin hangs on its runners, clear of the board over it.',
  },
});

export const diningTable = defineType({
  id: 'furniture.dining-table',
  kind: 'furniture',
  family: 'furniture',
  name: 'Dining table',
  description: 'Rectangular table top on four slim legs or on two closed steel frames.',
  icon: '🍽️',
  category: 'Dining',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Top colour', '#c9a77c'),
    legColor: color('Leg colour', '#2b2b2b'),
    legs: choice('Legs', { corner: 'Four corner legs', frames: 'Two closed steel frames' }),
    width: length('Width', 1.6, 0.8, 2.4),
    depth: length('Depth', 0.9, 0.6, 1.2),
    height: fixedLength('Height', 0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const shoeRack = defineType({
  id: 'furniture.shoe-rack',
  kind: 'furniture',
  family: 'furniture',
  name: 'Shoe rack',
  description:
    'Open rack: tiers of two bars each between two end frames; stands with its back to a wall.',
  icon: '🥾',
  category: 'Corridor',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Frame colour', '#f1f1ee'),
    barColor: color('Bar colour', '#c9cbcd'),
    width: length('Width', 0.9, 0.4, 1.4),
    depth: length('Depth', 0.3, 0.2, 0.4),
    height: length('Height', 0.4, 0.2, 0.9),
    tiers: count('Tiers', 2, 1, 4),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const rug = defineType({
  id: 'furniture.rug',
  kind: 'furniture',
  family: 'furniture',
  name: 'Rug or mat',
  description: 'A rug or a doormat lying on the floor; walked over, it takes no floor space.',
  icon: '🟫',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#3a3a3a'),
    borderColor: color('Border colour', '#262626'),
    width: length('Width', 0.8, 0.4, 4.0),
    depth: length('Depth', 0.5, 0.3, 3.0),
    height: fixedLength('Thickness', 0.012),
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
  description:
    'Sectional with a chaise at one end, a padded arm at the other and a bed that pulls out in front of the seat; the backrest is its back.',
  icon: '🛋️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#463c38'),
    width: length('Width', 2.72, 2.2, 3.4),
    depth: length('Length with the chaise', 1.75, 1.5, 2.2),
    chaiseWidth: length('Chaise width', 0.89, 0.7, 1.1),
    chaise: choice('Chaise (seen from the front)', { left: 'On the left', right: 'On the right' }),
    pullOut: fraction('Bed pulled out', 0),
    height: fixedLength('Height', 0.9),
    seat: fixedLength('Seat height', CORNER_SOFA.seat),
    footColor: color('Foot colour', '#c9ccd0', 'design'),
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
  description:
    'Low sideboard for a television: an open bay with a shelf at one end and a wide flap with a long handle; its back stands against the wall.',
  icon: '📺',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#8e6a3e'),
    width: length('Width', 1.78, 1.2, 2.2),
    depth: length('Depth', 0.36, 0.3, 0.5),
    height: length('Height', 0.33, 0.25, 0.6),
    bay: length('Open bay width', 0.58, 0.3, 0.8),
    baySide: choice('Open bay (seen from the front)', {
      left: 'On the left',
      right: 'On the right',
    }),
    handleColor: color('Handle colour', '#1c1c1c', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03, why: 'The handle on the flap.' },
});

export const COFFEE_TABLES = {
  shelf: 0.12,
};

export const coffeeTablePair = defineType({
  id: 'furniture.coffee-table-pair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Nesting coffee tables',
  description:
    'Two glass-topped coffee tables on dark metal frames: a long low one with a shelf and a taller square one that stands over it or beside it. One piece of furniture whose second table moves on its own.',
  icon: '🔲',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Frame colour', '#2b2725'),
    width: length('Long table length', 0.9, 0.6, 1.2),
    depth: length('Long table depth', 0.4, 0.3, 0.6),
    height: fixedLength('Long table height', 0.38),
    sideWidth: length('Square table width', 0.5, 0.4, 0.7),
    sideDepth: length('Square table depth', 0.5, 0.4, 0.7),
    sideHeight: fixedLength('Square table height', 0.44),
    sideX: length('Square table across', -0.8, -2, 2),
    sideZ: length('Square table forwards', 0, -2, 2),
    sideTurn: angle('Square table turn', 0),
    glassColor: color('Glass colour', '#c7d0d3', 'design'),
    shelfColor: color('Shelf colour', '#2f2a27', 'design'),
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

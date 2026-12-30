import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { FABRIC, clamp } from '../../cabinet';
import { arc, colorParam, cylinder, extrude, lathe, roundedBox, rod, shade } from '../../parts';
import type { Part, PartMaterial } from '../../types';
import { sizeOf } from '../size';

const BASE = 0.035;
const DECK = 0.025;
const POST = 0.095;
const CUBE = 0.35;
const CUBE_HEIGHT = 0.26;
const BASKET = 0.38;
const BASKET_DEPTH = 0.13;
const BED_WIDTH = 0.5;
const BED_DEPTH = 0.35;
const BED = 0.17;
const BOLSTER = 0.09;
const LIP = 0.06;
const PLATFORM_LEVEL = 0.27;
const CAVE_LEVEL = 0.36;
const BASKET_LEVEL = 0.52;
const SHORT_POST = 0.06;
const ROUND = 0.012;
const CUSHION = 0.03;
const SHORT_POST_SHIFT = 0.04;
const CLEAR = 0.03;
const COLLAR = POST + 0.03;

interface Tower {
  w: number;
  d: number;
  h: number;
  cube: { x0: number; x1: number; z0: number; z1: number; floor: number; top: number };
  post: { x: number; z: number };
  basket: { x: number; z: number; diameter: number; rim: number };
  platform: { x0: number; x1: number; z0: number; z1: number; top: number };
  bed: { x: number; z: number; width: number; depth: number; bottom: number };
}

const slab = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  height: number,
  color: string,
  role: Part['role'],
  material: PartMaterial = FABRIC,
): Part =>
  roundedBox(
    [(x0 + x1) / 2, y0 + height / 2, (z0 + z1) / 2],
    [x1 - x0, height, z1 - z0],
    ROUND,
    color,
    role,
    material,
  );

const post = (x: number, z: number, from: number, to: number, color: string): Part => ({
  ...cylinder([x, (from + to) / 2, z], POST, to - from, color, 'post'),
  material: FABRIC,
});

function towerOf(values: ParamValues): Tower {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const cubeDepth = Math.min(CUBE, d * 0.75);
  const floor = CAVE_LEVEL * h;
  const bedBottom = h - Math.min(BED, h / 5);
  const cubeTop =
    values.cave === 'none'
      ? floor + DECK
      : Math.min(floor + DECK + CUBE_HEIGHT, bedBottom - SHORT_POST);
  const diameter = Math.min(BASKET, w * 0.48, d);
  const basketX = w / 2 - diameter / 2;
  const postX = basketX - diameter / 2 - POST / 2;
  const postZ = clamp(0.03, -d / 2 + POST, d / 2 - diameter / 2);
  const cubeWidth = Math.min(CUBE, w * 0.45, postX - COLLAR / 2 + w / 2);
  const cube = {
    x0: -w / 2,
    x1: -w / 2 + cubeWidth,
    z0: -d / 2,
    z1: -d / 2 + cubeDepth,
    floor,
    top: cubeTop,
  };
  const between = (a: number, b: number) => (a + b) / 2;
  const shortX = (cube.x0 + cube.x1) / 2 + SHORT_POST_SHIFT;
  const cubeZ = (cube.z0 + cube.z1) / 2;
  const bedWidth = Math.min(Math.max(BED_WIDTH, postX - shortX + POST + 0.1), w);
  const bedX = clamp(between(shortX, postX), -w / 2 + bedWidth / 2, w / 2 - bedWidth / 2);
  const bedDepth = Math.min(Math.max(BED_DEPTH, Math.abs(postZ - cubeZ) + POST + 0.1), d);
  return {
    w,
    d,
    h,
    cube,
    post: { x: postX, z: postZ },
    basket: { x: basketX, z: postZ, diameter, rim: BASKET_LEVEL * h },
    platform: {
      x0: cube.x1 - 0.1,
      x1: values.basket === 'none' ? w / 2 : Math.min(w / 2, postX + POST / 2 + 0.2),
      z0: -d / 2 + 0.08,
      z1: d / 2,
      top: PLATFORM_LEVEL * h,
    },
    bed: {
      x: bedX,
      z: clamp(between(cubeZ, postZ), -d / 2 + bedDepth / 2, d / 2 - bedDepth / 2),
      width: bedWidth,
      depth: bedDepth,
      bottom: bedBottom,
    },
  };
}

function base(t: Tower, values: ParamValues): Part[] {
  const board = colorParam(values, 'woodColor');
  const sisal = colorParam(values, 'sisalColor');
  const { cube, platform, post: p } = t;
  const cubeX = (cube.x0 + cube.x1) / 2;
  const cubeZ = (cube.z0 + cube.z1) / 2;
  return [
    slab(-t.w / 2 + 0.04, platform.x1, -t.d / 2, t.d / 2, 0, BASE, board, 'board'),
    post(cubeX, cubeZ, BASE, cube.floor, sisal),
    post(p.x, p.z, BASE, platform.top - DECK, sisal),
    slab(
      platform.x0,
      platform.x1,
      platform.z0,
      platform.z1,
      platform.top - DECK,
      DECK,
      board,
      'board',
    ),
    slab(
      Math.max(platform.x0 + 0.04, cube.x1 + 0.02),
      platform.x1 - 0.06,
      platform.z0 + 0.06,
      platform.z1 - 0.04,
      platform.top,
      CUSHION,
      colorParam(values, 'cushionColor'),
      'detail',
    ),
    post(p.x, p.z, platform.top, t.bed.bottom, sisal),
  ];
}

const arch = (width: number, height: number): Vec2[] => {
  const r = width / 2;
  return [[r, 0], ...arc([0, height - r], r, 0, Math.PI, 8), [-r, 0]];
};

function cave(t: Tower, values: ParamValues): Part[] {
  const { cube } = t;
  const board = colorParam(values, 'woodColor');
  const plush = colorParam(values, 'fabricColor');
  const front = Math.min(cube.z1 + LIP, t.d / 2);
  const floor = slab(cube.x0, cube.x1, cube.z0, front, cube.floor, DECK, board, 'board');
  const x = (cube.x0 + cube.x1) / 2;
  const z = (cube.z0 + cube.z1) / 2;
  const width = cube.x1 - cube.x0;
  const depth = cube.z1 - cube.z0;
  const bottom = cube.floor + DECK;
  const height = cube.top - bottom;
  if (values.cave === 'none') return [floor];
  const opening = shade(plush, -0.6);
  const body =
    values.cave === 'round'
      ? lathe(
          [x, bottom, z],
          [
            [Math.min(width, depth) / 2, 0],
            [Math.min(width, depth) / 2, height],
            [0, height],
            [0, 0],
            [Math.min(width, depth) / 2, 0],
          ],
          plush,
          'body',
          FABRIC,
        )
      : slab(cube.x0, cube.x1, cube.z0, cube.z1, bottom, height, plush, 'body');
  const face = values.cave === 'round' ? z + Math.min(width, depth) / 2 : cube.z1;
  const archWidth = Math.min(0.2, width * 0.6);
  const archHeight = Math.min(0.19, height * 0.75);
  return [
    floor,
    body,
    extrude([x, bottom, face + 0.002], arch(archWidth, archHeight), 0.004, opening, 'detail'),
    slab(
      x - archWidth / 2,
      x + archWidth / 2,
      face,
      face + 0.03,
      bottom,
      CUSHION,
      colorParam(values, 'cushionColor'),
      'detail',
    ),
    rod(
      [
        values.cave === 'round' ? x + Math.min(width, depth) / 2 + 0.002 : cube.x1 + 0.002,
        bottom + height * 0.55,
        z,
      ],
      Math.min(0.1, height * 0.4),
      0.004,
      opening,
      'detail',
    ),
  ];
}

function bed(t: Tower, values: ParamValues): Part[] {
  const { bed: b } = t;
  const board = colorParam(values, 'woodColor');
  const plush = colorParam(values, 'fabricColor');
  const { cube } = t;
  const x0 = b.x - b.width / 2;
  const x1 = b.x + b.width / 2;
  const z0 = b.z - b.depth / 2;
  const z1 = b.z + b.depth / 2;
  const rim = t.h - b.bottom - DECK;
  const bolster = Math.min(BOLSTER, rim);
  const shortPost = {
    ...cylinder(
      [
        (cube.x0 + cube.x1) / 2 + SHORT_POST_SHIFT,
        (cube.top + b.bottom) / 2,
        (cube.z0 + cube.z1) / 2,
      ],
      POST,
      b.bottom - cube.top,
      plush,
      'post',
    ),
    material: FABRIC,
  };
  const top = b.bottom + DECK;
  return [
    ...(b.bottom - cube.top > 0.01 ? [shortPost] : []),
    slab(x0, x1, z0, z1, b.bottom, DECK, board, 'board'),
    slab(
      x0 + bolster,
      x1 - bolster,
      z0 + bolster,
      z1 - bolster,
      top,
      CUSHION,
      colorParam(values, 'plushColor'),
      'detail',
    ),
    slab(x0, x1, z0, z0 + bolster, top, rim, plush, 'body'),
    slab(x0, x1, z1 - bolster, z1, top, rim * 0.75, plush, 'body'),
    slab(x0, x0 + bolster, z0 + bolster, z1 - bolster, top, rim * 0.9, plush, 'body'),
    slab(x1 - bolster, x1, z0 + bolster, z1 - bolster, top, rim * 0.9, plush, 'body'),
  ];
}

function basket(t: Tower, values: ParamValues): Part[] {
  const { basket: b, post: p } = t;
  const plush = colorParam(values, 'fabricColor');
  const r = b.diameter / 2;
  const depth = Math.min(BASKET_DEPTH, b.rim - t.platform.top - CUSHION - CLEAR);
  if (depth < 0.05) return [];
  const bowl: Vec2[] = [
    [0, -depth],
    [r * 0.6, -depth],
    [r, 0],
    [r - 0.03, 0],
    [r * 0.6 - 0.02, -depth + 0.02],
    [0, -depth + 0.02],
    [0, -depth],
  ];
  return [
    lathe([b.x, b.rim, b.z], bowl, plush, 'body', FABRIC),
    lathe(
      [b.x, b.rim, b.z],
      [
        [r, -0.02],
        [r, 0.015],
        [r - 0.04, 0.015],
        [r - 0.04, -0.02],
        [r, -0.02],
      ],
      colorParam(values, 'plushColor'),
      'detail',
      FABRIC,
    ),
    { ...cylinder([p.x, b.rim, p.z], COLLAR, 0.035, plush, 'detail'), material: FABRIC },
  ];
}

function toy(t: Tower, values: ParamValues): Part[] {
  const { bed: b } = t;
  const x = b.x + b.width / 2 - 0.05;
  const z = b.z + b.depth / 2 - 0.02;
  const cord = Math.min(0.18, b.bottom - t.basket.rim - 0.06 - CLEAR);
  if (cord < 0.05) return [];
  const plush = colorParam(values, 'plushColor');
  return [
    cylinder([x, b.bottom - cord / 2, z], 0.004, cord, plush, 'detail'),
    {
      ...cylinder([x, b.bottom - cord - 0.022, z], 0.045, 0.045, plush, 'detail'),
      material: FABRIC,
    },
  ];
}

const mirrored = (part: Part): Part => ({
  ...part,
  center: [-part.center[0], part.center[1], part.center[2]],
});

export function tower(values: ParamValues): Part[] {
  const t = towerOf(values);
  const parts = [
    ...base(t, values),
    ...cave(t, values),
    ...(values.basket === 'none' ? [] : basket(t, values)),
    ...bed(t, values),
    ...toy(t, values),
  ];
  return values.basket === 'left' ? parts.map(mirrored) : parts;
}

import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { BOARD, FABRIC, clamp, wood } from '../../cabinet';
import { box, colorParam, cylinder, lathe, lowPoly, numberParam, rod } from '../../parts';
import type { Part, PartMaterial } from '../../types';
import { definePiece, type PieceModule } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { tower } from './tower';

const POST = 0.11;
const RIM = 0.15;
const WALL = 0.035;
const MAT = 0.008;
const CAVE = 0.4;
const CAVE_MIN = 0.22;
const CUSHION = 0.05;
const HEADROOM = 0.06;
const CAVE_TOP = 0.48;
const CAVE_BODY_MIN = 0.12;
const LIFT = 0.04;

interface Tree {
  w: number;
  d: number;
  h: number;
  r: number;
  x: number;
  z: number;
  top: number;
}

const withMaterial = (part: Part, material: PartMaterial): Part => ({ ...part, material });

const ring = (outer: number, inner: number, height: number): Vec2[] => [
  [outer, 0],
  [outer, height],
  [inner, height],
  [inner, 0],
  [outer, 0],
];

function treeOf(values: ParamValues): Tree {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const r = clamp(numberParam(values, 'bed'), 0.3, Math.min(w, d)) / 2;
  const rim = Math.min(RIM, h / 4);
  return { w, d, h, r, x: -w / 2 + r, z: -d / 2 + r, top: h - rim };
}

function bed(tree: Tree, values: ParamValues): Part[] {
  const plywood = wood(colorParam(values, 'woodColor'));
  const outer = tree.r * 0.9;
  const rim = tree.h - tree.top;
  return [
    withMaterial(
      cylinder([tree.x, tree.top - BOARD / 2, tree.z], tree.r * 2, BOARD, plywood.color, 'board'),
      plywood.material,
    ),
    lathe(
      [tree.x, tree.top, tree.z],
      ring(outer, outer - WALL, rim),
      colorParam(values, 'fabricColor'),
      'body',
      FABRIC,
    ),
    withMaterial(
      cylinder(
        [tree.x, tree.top + rim * 0.225, tree.z],
        (outer - WALL) * 2,
        rim * 0.45,
        colorParam(values, 'plushColor'),
        'detail',
      ),
      FABRIC,
    ),
  ];
}

function base(tree: Tree, values: ParamValues): Part[] {
  const plywood = wood(colorParam(values, 'woodColor'));
  const left = tree.x - POST / 2 - 0.04;
  const back = tree.z - POST / 2 - 0.04;
  const matLeft = left + 0.04;
  const matBack = tree.z + POST / 2 + 0.02;
  const matFront = tree.d / 2 - 0.04;
  const parts = [
    withMaterial(
      box(
        [(left + tree.w / 2) / 2, BOARD / 2, (back + tree.d / 2) / 2],
        [tree.w / 2 - left, BOARD, tree.d / 2 - back],
        plywood.color,
        'board',
      ),
      plywood.material,
    ),
    withMaterial(
      cylinder(
        [tree.x, (BOARD + tree.top - BOARD) / 2, tree.z],
        POST,
        tree.top - 2 * BOARD,
        colorParam(values, 'sisalColor'),
        'post',
      ),
      FABRIC,
    ),
  ];
  if (matFront - matBack < 0.1) return parts;
  return [
    ...parts,
    box(
      [(matLeft + tree.w / 2 - 0.04) / 2, BOARD + MAT / 2, (matBack + matFront) / 2],
      [tree.w / 2 - 0.04 - matLeft, MAT, matFront - matBack],
      colorParam(values, 'sisalColor'),
      'detail',
      FABRIC,
    ),
  ];
}

function caveOf(tree: Tree) {
  const diameter = Math.min(CAVE, tree.w / 2 - (tree.x + POST / 2) - 0.03, tree.d);
  const top = Math.min(CAVE_TOP, tree.top - BOARD - HEADROOM);
  const bottom = Math.max(BOARD + LIFT, top - 0.34);
  const body = top - CUSHION - 2 * BOARD - bottom;
  if (diameter < CAVE_MIN || body < CAVE_BODY_MIN) return undefined;
  const x = tree.x + POST / 2 + 0.03 + diameter / 2;
  const z = clamp(tree.z, -tree.d / 2 + diameter / 2, tree.d / 2 - diameter / 2);
  return { diameter, bottom, body, x, z };
}

function cave(tree: Tree, values: ParamValues): Part[] {
  const fit = values.cave === 'none' ? undefined : caveOf(tree);
  if (!fit) return [];
  const plywood = wood(colorParam(values, 'woodColor'));
  const r = fit.diameter / 2;
  const lid = fit.bottom + BOARD + fit.body;
  const square = values.cave === 'cube';
  const board = (y: number) =>
    withMaterial(
      square
        ? box(
            [fit.x, y + BOARD / 2, fit.z],
            [fit.diameter, BOARD, fit.diameter],
            plywood.color,
            'board',
          )
        : cylinder([fit.x, y + BOARD / 2, fit.z], fit.diameter, BOARD, plywood.color, 'board'),
      plywood.material,
    );
  const body = square
    ? box(
        [fit.x, fit.bottom + BOARD + fit.body / 2, fit.z],
        [fit.diameter - 0.01, fit.body, fit.diameter - 0.01],
        colorParam(values, 'fabricColor'),
        'body',
        FABRIC,
      )
    : lathe(
        [fit.x, fit.bottom + BOARD, fit.z],
        ring(r - 0.005, r - 0.005 - WALL, fit.body),
        colorParam(values, 'fabricColor'),
        'body',
        FABRIC,
      );
  return [
    board(fit.bottom),
    body,
    rod(
      [fit.x, fit.bottom + BOARD + fit.body * 0.45, fit.z + r - 0.015],
      Math.min(0.18, fit.body * 0.7),
      0.02,
      colorParam(values, 'plushColor'),
      'detail',
      'z',
      FABRIC,
    ),
    board(lid),
    withMaterial(
      box(
        [(tree.x + fit.x) / 2, lid + BOARD / 2, fit.z],
        [fit.x - tree.x, BOARD, Math.min(0.14, fit.diameter)],
        plywood.color,
        'board',
      ),
      plywood.material,
    ),
    withMaterial(
      cylinder(
        [fit.x, lid + BOARD + CUSHION / 2, fit.z],
        fit.diameter,
        CUSHION,
        colorParam(values, 'cushionColor'),
        'detail',
      ),
      FABRIC,
    ),
  ];
}

const parts: PieceModule['parts'] = (values) => {
  if (values.layout === 'tower') return tower(values);
  const tree = treeOf(values);
  return [...base(tree, values), ...cave(tree, values), ...bed(tree, values)];
};

const SHADOW: PieceModule['shadow'] = (values, ctx) =>
  lowPoly(parts(values, ctx), { details: false });

export default definePiece({
  id: 'furniture.cat-tree',
  parts,
  shadow: SHADOW,
  dimensions: furnitureDimensions,
});

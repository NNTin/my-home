import { rotate, type ParamValues } from '@my-home/shared';
import { LACQUER, METAL, wood } from '../cabinet';
import { box, colorParam, cylinder, numberParam } from '../parts';
import type { Part, PieceContext } from '../types';
import { frameOf, frameParts, frameSize } from './frame';
import { leafBoardParts } from './leafBoard';

const JAMB_GAP = 0.004;
const FLOOR_GAP = 0.009;
const PULL_BAR = 0.36;
const KNUCKLE = 0.016;
const FLAP = 0.03;

function glazedLeaf(width: number, height: number, depth: number, color: string): Part[] {
  const stile = width * 0.22;
  const rail = height * 0.11;
  const insideWidth = width - 2 * stile;
  const paneHeight = (height - 4 * rail) / 3;
  const rails = Array.from({ length: 4 }, (_, index) =>
    box(
      [0, (rail + paneHeight) * (index - 1.5), 0],
      [insideWidth, rail, depth],
      color,
      'sash',
      LACQUER,
    ),
  );
  const stiles = [-1, 1].map((side) =>
    box([(side * (width - stile)) / 2, 0, 0], [stile, height, depth], color, 'sash', LACQUER),
  );
  const panes = [-1, 0, 1].map((row) =>
    box([0, row * (rail + paneHeight), 0], [insideWidth, paneHeight, 0.016], '#c5ced0', 'glass', {
      roughness: 0.65,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      castShadow: false,
    }),
  );
  return [...stiles, ...rails, ...panes];
}

function lever(x: number, y: number, face: number, towardHinge: number, color: string): Part[] {
  const sign = Math.sign(face);
  return [
    box([x, y, face + sign * 0.003], [0.043, 0.043, 0.006], color, 'handle', METAL),
    box([x, y, face + sign * 0.021], [0.015, 0.015, 0.036], color, 'handle', METAL),
    box(
      [x + towardHinge * 0.043, y, face + sign * 0.038],
      [0.102, 0.014, 0.016],
      color,
      'handle',
      METAL,
    ),
  ];
}

function pullBar(x: number, y: number, face: number, tall: number, color: string): Part[] {
  const sign = Math.sign(face);
  const length = Math.min(PULL_BAR, tall * 0.8);
  const stand = length / 2 - 0.04;
  return [
    box([x, y, face + sign * 0.04], [0.022, length, 0.022], color, 'handle', METAL),
    ...[-stand, stand].map((offset) =>
      box([x, y + offset, face + sign * 0.02], [0.019, 0.02, 0.04], color, 'handle', METAL),
    ),
  ];
}

export function hingedDoorParts(values: ParamValues, ctx: PieceContext, swing: 1 | -1): Part[] {
  const frame = frameOf(values);
  const parts = frameParts(ctx, frame);
  const glazed = values.leaf === 'three-pane';
  if (!glazed && values.leaf !== 'solid') return parts;

  const jamb = frameSize(ctx, frame);
  const width = ctx.width - 2 * (jamb.width + JAMB_GAP);
  const height = ctx.height - jamb.width - JAMB_GAP - FLOOR_GAP;
  if (width <= 0 || height <= 0) return parts;

  const depth = glazed ? 0.056 : 0.04;
  const hinge = values.hingeSide === 'right' ? swing : -swing;
  const pivotX = (hinge * width) / 2;
  const pivotZ = swing * (jamb.depth / 6 + depth + JAMB_GAP);
  const centerY = (FLOOR_GAP - jamb.width - JAMB_GAP) / 2;
  const rotationY = (hinge * swing * numberParam(values, 'openAmount') * Math.PI) / 2;

  const leafColor = colorParam(values, 'leafColor');
  const handleColor = colorParam(values, 'handleColor');
  const slab = wood(leafColor);
  const leaf = glazed
    ? glazedLeaf(width, height, depth, leafColor)
    : [box([0, 0, 0], [width, height, depth], slab.color, 'leaf', slab.material)];
  const handleX = -hinge * width * (glazed ? 0.39 : 0.42);
  const handleY = -height / 2 + Math.min(1.05, height / 2);
  const insideFace = (swing * depth) / 2;
  const insideHandle = lever(handleX, handleY, insideFace, hinge, handleColor);
  const outsideHandle = glazed
    ? pullBar(handleX, handleY, -insideFace, height, handleColor)
    : lever(handleX, handleY, -insideFace, hinge, handleColor);

  const board = glazed
    ? []
    : leafBoardParts(values, { width, height, depth, swingFace: insideFace });
  for (const part of [...leaf, ...board, ...insideHandle, ...outsideHandle]) {
    const [x, z] = rotate(
      [part.center[0] - pivotX, part.center[2] - (swing * depth) / 2],
      rotationY,
    );
    parts.push({
      ...part,
      center: [pivotX + x, centerY + part.center[1], pivotZ + z],
      rotationY: part.rotationY + rotationY,
    });
  }
  const frameFace = swing * (jamb.depth / 2 - 0.001);
  for (const at of [-0.38, 0.38]) {
    const y = centerY + at * height;
    parts.push(
      {
        ...cylinder([pivotX, y, pivotZ], KNUCKLE, 0.072, handleColor, 'detail'),
        material: METAL,
      },
      box(
        [pivotX + (hinge * FLAP) / 2, y, (frameFace + pivotZ) / 2],
        [FLAP, 0.072, Math.abs(pivotZ - frameFace)],
        handleColor,
        'detail',
        METAL,
      ),
    );
  }
  return parts;
}

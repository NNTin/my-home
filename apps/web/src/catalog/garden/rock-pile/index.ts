import type { Vec2 } from '../../../geom/types';
import { box, colorParam, extrude, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece, type PieceModule } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';
import { jitter } from '../random';

const STONE = 0.3;
const CORNERS = 7;

function outline(sx: number, sz: number, seed: number): Vec2[] {
  const points = Array.from({ length: CORNERS }, (_, k): Vec2 => {
    const a = ((k + 0.5 * jitter(seed + k)) / CORNERS) * 2 * Math.PI;
    return [Math.cos(a), Math.sin(a)];
  });
  const [xs, zs] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return points.map(([x, z]) => [
    ((x - x0) / (x1 - x0) - 0.5) * sx,
    ((z - z0) / (z1 - z0) - 0.5) * sz,
  ]);
}

const parts: PieceModule['parts'] = (values) => {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const layers = Math.max(1, Math.round(h / 0.2));
  const layer = h / layers;
  const unit = Math.max(STONE, Math.sqrt((w * d * layers) / 150));
  const parts: Part[] = [];
  let seed = 1;
  for (let l = 0; l < layers; l++) {
    const shrink = 1 - (0.5 * l) / layers;
    const [lw, ld] = [w * shrink, d * Math.max(0.35, shrink)];
    const across = Math.max(1, Math.round(lw / unit));
    const deep = Math.max(1, Math.round(ld / unit));
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < deep; j++) {
        const r = jitter(seed++);
        const deepness = jitter(seed++);
        const tallness = jitter(seed++);
        const turn = (jitter(seed++) - 0.5) * 0.9;
        const [cw, cd] = [lw / across, ld / deep];
        const [sin, cos] = [Math.abs(Math.sin(turn)), Math.cos(turn)];
        const [wide, long] = [cw * (0.8 + 0.2 * r), cd * (0.75 + 0.25 * deepness)];
        const fit = Math.min(1, cw / (wide * cos + long * sin), cd / (wide * sin + long * cos));
        const [sx, sz] = [wide * fit, long * fit];
        const [spanX, spanZ] = [sx * cos + sz * sin, sx * sin + sz * cos];
        const first = i === 0 && j === 0;
        const sy =
          l === layers - 1
            ? layer * (first ? 1 : 0.8 + 0.2 * tallness)
            : layer * (1 + 0.1 * tallness);
        const x = -lw / 2 + cw * i + (i === 0 ? spanX / 2 : cw - spanX / 2);
        const z = -ld / 2 + cd * j + (j === 0 ? spanZ / 2 : cd - spanZ / 2);
        const y0 = l * layer;
        const tone = shade(color, (r - 0.5) * 0.3);
        parts.push(
          {
            ...extrude([x, y0 + sy * 0.39, z], outline(sx, sz, seed), sy * 0.78, tone, 'body'),
            rotationX: Math.PI / 2,
            rotationY: turn,
          },
          extrude(
            [x, y0 + sy / 2, z],
            outline(sx * 0.82, sy, seed + 9),
            sz * 0.7,
            tone,
            'body',
            turn,
          ),
        );
      }
    }
  }
  return parts;
};

const SHADOW: PieceModule['shadow'] = (values) => {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const layers = Math.max(1, Math.round(h / 0.2));
  const layer = h / layers;
  return Array.from({ length: layers }, (_, l) => {
    const shrink = 1 - (0.5 * l) / layers;
    const sy = l === layers - 1 ? layer * 0.9 : layer;
    return box(
      [0, l * layer + sy / 2, 0],
      [w * shrink * 0.9, sy, d * Math.max(0.35, shrink) * 0.9],
      color,
      'body',
    );
  });
};

export default definePiece({
  id: 'garden.rock-pile',
  parts,
  shadow: SHADOW,
  dimensions: furnitureDimensions,
});

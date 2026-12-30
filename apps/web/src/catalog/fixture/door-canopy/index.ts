import type { Vec2 } from '../../../geom/types';
import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, extrude, strip, tilted } from '../../parts';
import { definePiece, type Part } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const BAR = 0.03;
const RAIL = 0.045;
const PANEL = 0.006;
const STEPS = 6;

function canopyArc(depth: number, height: number): Vec2[] {
  const [z0, z1] = [-depth / 2 + BAR / 2, depth / 2 - BAR / 2];
  const [y0, y1] = [height - BAR / 2, BAR / 2];
  return Array.from({ length: STEPS + 1 }, (_, i): Vec2 => {
    const t = i / STEPS;
    return [z0 + (z1 - z0) * t, y0 - (y0 - y1) * t * t];
  });
}

export default definePiece({
  id: 'fixture.door-canopy',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const frame = colorParam(values, 'frameColor');
    const panel = colorParam(values, 'panelColor');
    const arc = canopyArc(d, h);
    const front: Vec2 = [d / 2 - BAR / 2, BAR / 2];
    const sheet: Part['material'] = {
      ...GLASS,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      castShadow: false,
    };
    const arms = [-1, 1].map((side) =>
      extrude(
        [side * (w / 2 - BAR / 2), 0, 0],
        strip(arc, BAR),
        BAR,
        frame,
        'frame',
        -Math.PI / 2,
        LACQUER,
      ),
    );
    const panes = arc.slice(1).map(([z, y], i): Part => {
      const [pz, py] = arc[i] ?? [z, y];
      const [dz, dy] = [z - pz, y - py];
      return tilted(
        box(
          [0, (y + py) / 2, (z + pz) / 2],
          [w - 2 * BAR, PANEL, Math.hypot(dz, dy)],
          panel,
          'glass',
          sheet,
        ),
        Math.atan2(-dy, dz),
      );
    });
    return [
      box([0, h - RAIL / 2, -d / 2 + BAR / 2], [w, RAIL, BAR], frame, 'frame', LACQUER),
      box([0, front[1], front[0]], [w, BAR, BAR], frame, 'frame', LACQUER),
      ...arms,
      ...panes,
    ];
  },
  dimensions: furnitureDimensions,
});

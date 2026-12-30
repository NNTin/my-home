import { wood } from '../../cabinet';
import { box, colorParam, dimension, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const PALING = 0.045;
const PITCH = 0.08;
const WIRE = 0.004;
const WIRES_AT = [0.25, 0.75];

export default definePiece({
  id: 'garden.paling-edging',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const count = Math.max(2, Math.round((w - PALING) / PITCH) + 1);
    const step = (w - PALING) / (count - 1);
    const paling = d - WIRE;
    const parts: Part[] = Array.from({ length: count }, (_, i) =>
      box(
        [-w / 2 + PALING / 2 + i * step, h / 2, -WIRE / 2],
        [PALING, h, paling],
        i % 2 ? shade(color, -0.06) : color,
        'post',
        material,
      ),
    );
    for (const at of WIRES_AT)
      parts.push(box([0, h * at, d / 2 - WIRE / 2], [w, WIRE, WIRE], shade(color, -0.4), 'detail'));
    return parts;
  },
  dimensions: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    return [
      dimension([-w / 2, h, -d / 2], [w / 2, h, -d / 2], w, 'Length'),
      dimension([w / 2 - PALING, 0, -d / 2], [w / 2 - PALING, h, -d / 2], h, 'Height'),
    ];
  },
});

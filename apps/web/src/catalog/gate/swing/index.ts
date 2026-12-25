import { fenceLine } from '../../fence';
import { gateParts, gateSpec } from '../../gate';
import { dimension } from '../../parts';
import { definePiece } from '../../types';

export default definePiece({
  id: 'gate.swing',
  parts: (values, ctx) =>
    gateParts(
      values,
      fenceLine(
        'preview',
        [
          [-ctx.width / 2, 0],
          [ctx.width / 2, 0],
        ],
        ctx.height,
        0,
        0,
        gateSpec(values),
      ),
    ),
  dimensions: (_values, { width: w, height: h }) => [
    dimension([-w / 2, 0, 0], [w / 2, 0, 0], w, 'Width'),
    dimension([w / 2, 0, 0], [w / 2, h, 0], h, 'Height'),
  ],
});

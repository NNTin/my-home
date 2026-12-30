import { METAL } from '../../cabinet';
import { box, colorParam, numberParam, shade } from '../../parts';
import { definePiece, type Part } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const PROUD = 0.003;
const SLOT = 0.006;
const OPEN = 0.6;

export default definePiece({
  id: 'fixture.outdoor-lamp',
  parts: (values) => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    const color = colorParam(values, 'color');
    const count = Math.max(1, Math.round(numberParam(values, 'slots')));
    const pitch = (h * OPEN) / count;
    const slots = Array.from({ length: count }, (_, i): Part =>
      box(
        [0, h * (1 - OPEN) * 0.5 + pitch * (i + 0.5), d / 2 - PROUD / 2],
        [w * 0.7, Math.min(SLOT, pitch / 2), PROUD],
        shade(color, -0.6),
        'detail',
        METAL,
      ),
    );
    return [box([0, h / 2, -PROUD / 2], [w, h, d - PROUD], color, 'body', METAL), ...slots];
  },
  dimensions: furnitureDimensions,
});

import { alongRun, METAL } from '../../cabinet';
import {
  colorParam,
  dimension,
  extrude,
  numberParam,
  plank,
  rod,
  strip,
  veneerTint,
} from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const HOOK_WIDTH = 0.005;
const HOOK_GAUGE = 0.004;

const BACK = { thickness: 0.016, inset: 0.02 };

const HOOK = strip(
  [
    [HOOK_GAUGE / 2, 0],
    [HOOK_GAUGE / 2, -0.05 + HOOK_GAUGE / 2],
    [0.022 - HOOK_GAUGE / 2, -0.05 + HOOK_GAUGE / 2],
    [0.022 - HOOK_GAUGE / 2, -0.036],
  ],
  HOOK_GAUGE,
);

export default definePiece({
  id: 'kitchen.wall-shelf',
  parts: (values) => {
    const { width: w, depth: d, height: t } = sizeOf(values);
    const finish = String(values.finish);
    const color = colorParam(values, 'color');
    const tint = finish === 'wood.veneer' ? (veneerTint(color) ?? '#ffffff') : color;
    const parts: Part[] = [plank([0, t / 2, 0], [w, t, d], tint, 'board', { finish })];
    const back = numberParam(values, 'back');
    if (back > 0)
      parts.push(
        plank(
          [0, t + back / 2, (BACK.thickness - d) / 2],
          [w - 2 * BACK.inset, back, BACK.thickness],
          tint,
          'board',
          { finish },
        ),
      );
    if (String(values.rail) === 'hooks') {
      const rail = colorParam(values, 'railColor');
      const y = -numberParam(values, 'railDrop');
      const length = Math.min(numberParam(values, 'railLength'), Math.max(0.2, w - 0.1));
      const cx = alongRun(numberParam(values, 'railAt'), length, w);
      const z = -d / 2 + 0.025;
      parts.push(
        rod([cx, y, z], 0.012, length, rail, 'detail', 'x', METAL),
        ...[-1, 1].map((side) =>
          rod(
            [cx + side * (length / 2 - 0.02), y, -d / 2 + 0.0125],
            0.016,
            0.025,
            rail,
            'detail',
            'z',
            METAL,
          ),
        ),
      );
      const hooks = Math.min(numberParam(values, 'hooks'), Math.floor(length / 0.04));
      for (let i = 0; i < hooks; i++) {
        const x = cx - length / 2 + (length / hooks) * (i + 0.5);
        parts.push(
          extrude([x, y - 0.005, z + 0.006], HOOK, HOOK_WIDTH, rail, 'detail', -Math.PI / 2, METAL),
        );
      }
    }
    return parts;
  },
  dimensions: (values) => {
    const { width: w, depth: d, height: t } = sizeOf(values);
    const lines = [
      dimension([-w / 2, t, d / 2], [w / 2, t, d / 2], w, 'Length'),
      dimension([w / 2, t, d / 2], [w / 2, t, -d / 2], d, 'Depth'),
      dimension([-w / 2, 0, d / 2], [-w / 2, t, d / 2], t, 'Thickness'),
    ];
    if (String(values.rail) === 'hooks') {
      const drop = numberParam(values, 'railDrop');
      lines.push(
        dimension(
          [-w / 2 + 0.1, -drop, -d / 2],
          [-w / 2 + 0.1, 0, -d / 2],
          drop,
          'Rail below the board',
        ),
      );
    }
    return lines;
  },
});

import { box, colorParam, lathe, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../../furniture/size';
import { bushProfile } from '../plants';
import { jitter } from '../random';

const CLUMPS = 5;
const FLOWERS = 14;
const ROSE = 0.07;

const crown = (radius: number, height: number) =>
  bushProfile(radius, height).filter((_, k) => (k > 2 ? k % 2 : !k));

export default definePiece({
  id: 'garden.shrub',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const leaf = colorParam(values, 'leafColor');
    const parts: Part[] = [lathe([0, 0, 0], crown(w * 0.45, h * 0.94), leaf, 'body')];
    const clumps = Array.from({ length: CLUMPS }, (_, i) => {
      const a = ((i + jitter(i) * 0.6) / CLUMPS) * 2 * Math.PI;
      const radius = w * (0.2 + 0.07 * jitter(i + 20));
      const bottom = h * (0.05 + 0.3 * jitter(i + 40));
      const height = h * (0.6 + 0.12 * (i % 3)) - bottom;
      const [x, z] = [Math.cos(a) * w * 0.23, Math.sin(a) * w * 0.23];
      parts.push(
        lathe([x, bottom, z], crown(radius, height), shade(leaf, 0.04 + (i % 3) * 0.05), 'body'),
      );
      return { a, radius, bottom, height, x, z };
    });
    if (String(values.flowers) === 'roses') {
      const flower = colorParam(values, 'flowerColor');
      const rose = Math.min(ROSE, w * 0.15);
      for (let i = 0; i < FLOWERS; i++) {
        const c = clumps[i % CLUMPS]!;
        const a = c.a + (jitter(i) - 0.5) * 1.6;
        const [x, z] = [c.x + Math.cos(a) * c.radius * 0.93, c.z + Math.sin(a) * c.radius * 0.93];
        const within = Math.min(1, (w / 2 - rose * 0.71) / Math.hypot(x, z));
        parts.push({
          ...box(
            [x * within, c.bottom + c.height * (0.2 + 0.4 * jitter(i + 50)), z * within],
            [rose, rose, rose],
            flower,
            'detail',
          ),
          rotationY: -a,
        });
      }
    }
    return parts;
  },
  dimensions: roundDimensions,
});

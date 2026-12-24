import { clamp, handle, LACQUER } from '../../cabinet';
import { box, colorParam, dimension, numberParam, roundedBox, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const DOOR = 0.04;
const SEAL = 0.006;
const KICK = 0.04;
const EDGE = 0.008;
const INSET = 0.002;
const TOP = 0.003;
const NARROW = 0.43;
const BAR = 0.035;
const DISPLAY = { width: 0.16, height: 0.08, at: 0.74, proud: 0.002 };

const sideBySide = (values: Record<string, unknown>) => String(values.doors) === 'side-by-side';
const joint = (width: number) => -width / 2 + width * NARROW;

export default definePiece({
  id: 'appliance.fridge-freezer',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const bar = colorParam(values, 'handleColor');
    const face = d / 2;
    const dark = shade(color, -0.75);
    const carcass = [
      box(
        [0, h / 2, -(DOOR + SEAL) / 2],
        [w, h, d - DOOR - SEAL],
        shade(color, -0.12),
        'body',
        LACQUER,
      ),
      box([0, h / 2, face - DOOR - SEAL / 2], [w - 0.02, h - 0.01, SEAL], dark, 'detail', LACQUER),
      box(
        [0, KICK / 2, face - DOOR / 2 - 0.01],
        [w - 0.03, KICK, DOOR - 0.02],
        dark,
        'detail',
        LACQUER,
      ),
    ];
    if (sideBySide(values)) {
      const split = joint(w);
      const leaf = (left: number, right: number) =>
        roundedBox(
          [(left + right) / 2, (KICK + h) / 2, face - DOOR / 2],
          [right - left, h - KICK - 2 * TOP, DOOR],
          EDGE,
          color,
          'leaf',
          LACQUER,
        );
      const grip = Math.min(0.82, h - 0.5);
      const wide = w / 2 - INSET - (split + INSET);
      const panel = Math.min(DISPLAY.width, wide - 0.06);
      return [
        ...carcass,
        leaf(-w / 2 + INSET, split - INSET),
        leaf(split + INSET, w / 2 - INSET),
        handle(split - BAR, h * 0.6, face, grip, dark, true, LACQUER),
        handle(split + BAR, h * 0.6, face, grip, dark, true, LACQUER),
        box(
          [(split + w / 2) / 2, h * DISPLAY.at, face + DISPLAY.proud / 2],
          [panel, DISPLAY.height, DISPLAY.proud],
          shade(color, -0.85),
          'detail',
          LACQUER,
        ),
      ];
    }
    const f = clamp(numberParam(values, 'freezer'), 0.2, h - 0.3);
    const grip = Math.min(0.5, h - f - 0.15);
    const door = (bottom: number, top: number) =>
      roundedBox(
        [0, (bottom + top) / 2, face - DOOR / 2],
        [w - 2 * INSET, top - bottom - 2 * TOP, DOOR],
        EDGE,
        color,
        'leaf',
        LACQUER,
      );
    return [
      ...carcass,
      door(f, h),
      door(KICK, f),
      handle(w / 2 - 0.05, f + 0.1 + grip / 2, face, grip, bar, true, LACQUER),
      handle(0, f - 0.06, face, w * 0.6, bar, false, LACQUER),
    ];
  },
  dimensions: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    if (sideBySide(values)) {
      const narrow = w * NARROW;
      return [
        ...furnitureDimensions(values),
        dimension([-w / 2, h / 2, d / 2], [joint(w), h / 2, d / 2], narrow, 'Freezer door'),
      ];
    }
    const f = clamp(numberParam(values, 'freezer'), 0.2, h - 0.3);
    return [
      ...furnitureDimensions(values),
      dimension([-w / 2, 0, d / 2], [-w / 2, f, d / 2], f, 'Freezer door'),
    ];
  },
});

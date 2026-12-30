import { WINDOW_BOARD_BEYOND, WINDOW_BOARD_RISE, type ParamValues } from '@my-home/shared';
import type { Vec3 } from '../../geom/types';
import { FABRIC, GLASS, LACQUER } from '../cabinet';
import { box, shade } from '../parts';
import type { Part, PieceContext } from '../types';
import { fittingCount, framedDimensions } from './frame';
import { blindParts, curtainParts, shutterParts, type SashPane } from './windowCoverings';
import { windowLayout, type PartFn } from './windowLayout';

const rounded = (part: Part, radius: number): Part => ({
  ...part,
  shape: 'roundedBox',
  radius: Math.min(radius, ...part.size.map((n) => n / 2)),
});

export function windowParts(typeId: string, values: ParamValues, ctx: PieceContext): Part[] {
  const L = windowLayout(ctx, values);
  const { o, w, h, d, f } = L;
  const s = ctx.outside ?? 1;
  const at = (x: number, y: number, t1: number, t2: number, size: [number, number]) => ({
    center: [x, y, (s * (t1 + t2)) / 2] as Vec3,
    size: [size[0], size[1], Math.abs(t2 - t1)] as Vec3,
  });
  const part: PartFn = (x, y, t1, t2, size, color, role, material) => {
    const { center, size: full } = at(x, y, t1, t2, size);
    return box(center, full, color, role, material ?? (role === 'curtain' ? FABRIC : LACQUER));
  };
  const rightX = -s;

  const parts: Part[] = [];
  const frame = o.frameColor;
  const [fo, fi] = [L.frameOuter, L.frameInner];
  parts.push(part(-w / 2 + f / 2, 0, fo, fi, [f, h], frame, 'frame'));
  parts.push(part(w / 2 - f / 2, 0, fo, fi, [f, h], frame, 'frame'));
  parts.push(part(0, h / 2 - f / 2, fo, fi, [w - 2 * f, f], frame, 'frame'));
  parts.push(part(0, -h / 2 + f / 2, fo, fi, [w - 2 * f, f], frame, 'frame'));

  const n = fittingCount(typeId, 'sashes', values, w);
  const innerH = h - 2 * f;
  const mullion = (i: number) => -w / 2 + f + ((w - 2 * f) * i) / n;
  for (let i = 1; i < n; i++) parts.push(part(mullion(i), 0, fo, fi, [f, innerH], frame, 'frame'));

  const [so, si] = [L.sashOuter, L.sashInner];
  const panes: SashPane[] = [];
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? -w / 2 + f : mullion(i) + f / 2;
    const b = i === n - 1 ? w / 2 - f : mullion(i + 1) - f / 2;
    const bw = b - a;
    const cx = (a + b) / 2;
    const sw = Math.min(o.sashWidth, bw / 4, innerH / 4);
    parts.push(part(a + sw / 2, 0, so, si, [sw, innerH], frame, 'sash'));
    parts.push(part(b - sw / 2, 0, so, si, [sw, innerH], frame, 'sash'));
    parts.push(part(cx, innerH / 2 - sw / 2, so, si, [bw - 2 * sw, sw], frame, 'sash'));
    parts.push(part(cx, -innerH / 2 + sw / 2, so, si, [bw - 2 * sw, sw], frame, 'sash'));
    const gm = (so + si) / 2;
    const gd = Math.min(o.glassDepth, so - si);
    panes.push({
      x: cx,
      width: bw - 2 * sw,
      height: innerH - 2 * sw,
      sashHeight: innerH,
      sashFace: si,
    });
    parts.push(
      part(cx, 0, gm - gd / 2, gm + gd / 2, [bw - 2 * sw, innerH - 2 * sw], o.glassColor, 'glass', {
        ...GLASS,
        transparent: true,
        opacity: o.glassOpacity,
        depthWrite: false,
      }),
    );

    const towardsMiddle =
      Math.abs(cx) > 1e-6 && n > 1 ? -Math.sign(cx) : o.handleSide === 'right' ? rightX : -rightX;
    const handleX = towardsMiddle > 0 ? b - sw / 2 : a + sw / 2;
    const hingeX = towardsMiddle > 0 ? a + sw / 4 : b - sw / 4;
    const face = si;
    parts.push(
      part(handleX, 0, face, face - 0.012, [Math.min(0.032, sw), 0.075], o.handleColor, 'handle'),
    );
    parts.push(
      rounded(
        part(
          handleX,
          -0.045,
          face - 0.012,
          face - 0.034,
          [Math.min(0.022, sw), 0.12],
          o.handleColor,
          'handle',
        ),
        0.008,
      ),
    );
    for (const y of [innerH / 2 - 0.05, -innerH / 2 + 0.05]) {
      parts.push(part(hingeX, y, face, face - 0.016, [0.018, 0.06], shade(frame, -0.08), 'detail'));
    }
  }

  const boardOuter = fi;
  const boardInner = -d / 2 - o.boardOverhang;
  const top = -h / 2 + WINDOW_BOARD_RISE;
  const overFloor = ctx.sill === undefined || ctx.sill >= o.boardThickness - WINDOW_BOARD_RISE;
  if (boardOuter > boardInner && overFloor) {
    parts.push(
      rounded(
        part(
          0,
          top - o.boardThickness / 2,
          boardOuter,
          boardInner,
          [w + 2 * WINDOW_BOARD_BEYOND, o.boardThickness],
          o.boardColor,
          'board',
        ),
        o.boardThickness / 3,
      ),
    );
  }
  parts.push(
    part(0, -h / 2 - 0.005, fo, d / 2 + o.sillOverhang, [w + 0.06, 0.02], o.sillColor, 'sill'),
  );

  if (o.shutter !== 'none') parts.push(...shutterParts(L, ctx, part));
  if (o.curtain !== 'none') parts.push(...curtainParts(L, s, ctx));
  if (o.blind !== 'none') for (const pane of panes) parts.push(...blindParts(L, pane, s, part));
  return parts;
}

export const windowDimensions = (typeId: string, values: ParamValues, ctx: PieceContext) =>
  framedDimensions(values, ctx, {
    count: fittingCount(typeId, 'sashes', values, ctx.width),
    each: 'Sash',
  });

export const isCurtainPanel = (part: Part): boolean =>
  part.role === 'curtain' && part.shape === 'sheet';

export function curtainPanels(values: ParamValues, ctx: PieceContext): Part[] {
  const L = windowLayout(ctx, values);
  if (L.o.curtain === 'none') return [];
  return curtainParts(L, ctx.outside ?? 1, ctx).filter(isCurtainPanel);
}

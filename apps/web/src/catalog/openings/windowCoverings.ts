import { LACQUER } from '../cabinet';
import { shade } from '../parts';
import type { Part, PieceContext } from '../types';
import type { PartFn, WindowLayout } from './windowLayout';

const ROD = 0.022;
const ROD_OFF_WALL = 0.09;
const ROD_OFF_FACE = 0.06;
const UNDER_CEILING = 0.03;
const OVER_FLOOR = 0.015;
const SHORTEST_PANEL = 0.05;
const THINNEST = 0.001;

export function shutterParts(L: WindowLayout, ctx: PieceContext, part: PartFn): Part[] {
  const { o, w, h, d } = L;
  const parts: Part[] = [];
  const casing = shade(o.shutterColor, -0.08);
  const bh =
    o.shutter === 'inside'
      ? Math.min(o.shutterBoxHeight, ctx.headroom ?? Infinity)
      : o.shutterBoxHeight;
  const inReveal = o.shutter === 'inside' && L.setback >= 0.05;
  if (o.shutter === 'outside') {
    parts.push(
      part(0, h / 2 + bh / 2, d / 2, d / 2 + o.shutterBoxDepth, [w + 0.06, bh], casing, 'shutter'),
    );
  } else if (bh >= THINNEST) {
    parts.push(
      part(0, h / 2 + bh / 2, -d / 2, -d / 2 - 0.03, [w + 0.1, bh], o.frameColor, 'shutter'),
    );
  }
  const [r1, r2] = inReveal ? [L.frameOuter + 0.005, L.frameOuter + 0.05] : [d / 2, d / 2 + 0.05];
  const railX = inReveal ? w / 2 - 0.015 : w / 2 + 0.015;
  parts.push(part(-railX, 0, r1, r2, [0.03, h], casing, 'shutter'));
  parts.push(part(railX, 0, r1, r2, [0.03, h], casing, 'shutter'));
  const drop = o.shutterClosed * h;
  if (drop > 1e-3) {
    const mid = (r1 + r2) / 2;
    parts.push(
      part(
        0,
        h / 2 - drop / 2,
        mid - 0.007,
        mid + 0.007,
        [2 * railX - 0.01, drop],
        o.shutterColor,
        'shutter',
      ),
    );
  }
  return parts;
}

export function curtainRod(L: WindowLayout, ctx: PieceContext): { y: number; t: number } {
  const { o, h, d } = L;
  const room = ctx.headroom ?? Infinity;
  const underCeiling = Math.max(room - UNDER_CEILING - ROD / 2, Math.min(ROD / 2, room - ROD / 2));
  const step = ctx.ceilingStep;
  if (step && underCeiling < o.curtainRodHeight && step.headroom - room >= 2 * ROD) {
    const onFace = Math.min(o.curtainRodHeight, (room + step.headroom) / 2);
    return { y: h / 2 + onFace, t: -d / 2 - step.reach - ROD_OFF_FACE };
  }
  return { y: h / 2 + Math.min(o.curtainRodHeight, underCeiling), t: -d / 2 - ROD_OFF_WALL };
}

export function curtainParts(L: WindowLayout, s: number, ctx: PieceContext, part: PartFn): Part[] {
  const { o, w, h } = L;
  const reach = (pier = Infinity) => Math.min(o.curtainRodReach, Math.max(0, pier));
  const from = -w / 2 - reach(ctx.pier?.before);
  const to = w / 2 + reach(ctx.pier?.after);
  const span = to - from;
  const { y: rodY, t: rodT } = curtainRod(L, ctx);
  const parts = [
    part(
      (from + to) / 2,
      rodY,
      rodT - ROD / 2,
      rodT + ROD / 2,
      [span, ROD],
      o.curtainRodColor,
      'curtain',
      LACQUER,
    ),
  ];
  const top = rodY - 0.01;
  const hem =
    ctx.sill !== undefined ? -h / 2 - ctx.sill + Math.max(OVER_FLOOR, o.curtainHem) : -h / 2 - 0.15;
  const bottom = Math.min(hem, top - SHORTEST_PANEL);
  const bunched = Math.min(0.32, span / 4);
  const panel = (fromEnd: 1 | -1, full: number) => {
    const width = bunched + (full - bunched) * o.curtainClosed;
    const x = fromEnd > 0 ? to - width / 2 : from + width / 2;
    return part(
      x,
      (top + bottom) / 2,
      rodT - 0.035,
      rodT + 0.005,
      [width, top - bottom],
      o.curtainColor,
      'curtain',
    );
  };
  const leftEnd = s > 0 ? 1 : -1;
  if (o.curtain === 'both') parts.push(panel(1, span / 2), panel(-1, span / 2));
  else parts.push(panel(o.curtain === 'left' ? leftEnd : (-leftEnd as 1 | -1), span));
  return parts;
}

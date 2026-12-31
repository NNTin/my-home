import { FABRIC, LACQUER } from '../cabinet';
import type { Vec2, Vec3 } from '../../geom/types';
import { box, cylinder, extrude, shade, sheet } from '../parts';
import type { Part, PieceContext } from '../types';
import { curtainFront } from './curtainBacklight';
import type { PartFn, WindowLayout } from './windowLayout';

const ROD = 0.022;
const ROD_OFF_WALL = 0.14;
const ROD_OFF_FACE = 0.11;
const UNDER_CEILING = 0.03;
const OVER_FLOOR = 0.015;
const SHORTEST_PANEL = 0.05;
const THINNEST = 0.001;
const CAP = 0.025;
const CAP_DIAMETER = 0.03;
const BRACKET = 0.015;
const BRACKET_IN = 0.05;
const UNDER_LID = 0.005;

const EYELET_PITCH = 0.18;
const EDGE = 0.04;
const STACKED = 0.3;
const MEET = 0.01;
const HEADING = 0.025;
const HEM_DEPTH = 0.85;
const LINING = 0.003;
const BACK_CLEAR = 0.01;
const SHALLOWEST = 0.016;
const CLOTH_ROWS = 4;
const BOW_STEPS = 4;
const MOST_BOW_STEPS = 36;
const MOST_QUADS = 150;

const RAIL = 0.02;
const RAIL_DEPTH = 0.018;
const PLEAT = 0.02;
const PLEAT_DEPTH = 0.006;
const CLOTH = 0.0015;
const CORD = 0.003;
const CORD_IN = 0.09;
const CASSETTE = 0.045;
const CASSETTE_DEPTH = 0.04;
const PAST_GLASS = 0.005;
const ROLLER_OFF_SASH = 0.012;
const BAR = 0.02;
const PLEATED_OPACITY = 0.85;
const ROLLER_OPACITY = 0.95;

export interface SashPane {
  x: number;
  width: number;
  height: number;
  sashHeight: number;
  sashFace: number;
}

const cloth = (opacity: number) => ({
  ...FABRIC,
  transparent: true,
  opacity,
  depthWrite: false,
});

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

export interface RodPlace {
  y: number;
  t: number;
  mount: number;
  ceiling: number;
}

export function curtainRod(L: WindowLayout, ctx: PieceContext): RodPlace {
  const { o, h, d } = L;
  const room = ctx.headroom ?? Infinity;
  const underCeiling = Math.max(room - UNDER_CEILING - ROD / 2, Math.min(ROD / 2, room - ROD / 2));
  const step = ctx.ceilingStep;
  if (step && underCeiling < o.curtainRodHeight && step.headroom - room >= 2 * ROD) {
    const onFace = Math.min(o.curtainRodHeight, (room + step.headroom) / 2);
    const face = -d / 2 - step.reach;
    return {
      y: h / 2 + onFace,
      t: face - ROD_OFF_FACE,
      mount: face,
      ceiling: h / 2 + step.headroom,
    };
  }
  return {
    y: h / 2 + Math.min(o.curtainRodHeight, underCeiling),
    t: -d / 2 - ROD_OFF_WALL,
    mount: -d / 2,
    ceiling: h / 2 + room,
  };
}

export interface EyeletWave {
  x: number[];
  out: (scale: number) => number[];
  u: number[];
  eyelets: number[];
  depth: number;
}

const polyline = (x: readonly number[], out: readonly number[]) => {
  let length = 0;
  for (let i = 1; i < x.length; i++) {
    length += Math.hypot((x[i] ?? 0) - (x[i - 1] ?? 0), (out[i] ?? 0) - (out[i - 1] ?? 0));
  }
  return length;
};

function bisect(low: number, high: number, below: (at: number) => boolean): number {
  for (let i = 0; i < 48; i++) {
    const mid = (low + high) / 2;
    if (below(mid)) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function eyeletWave(fabric: number, extent: number, back: number): EyeletWave {
  const edge = Math.min(EDGE, fabric / 4);
  const bows = Math.max(1, Math.round((fabric - 2 * edge) / EYELET_PITCH));
  const arc = (fabric - 2 * edge) / bows;
  const steps = Math.max(2, Math.min(BOW_STEPS, Math.floor(MOST_BOW_STEPS / bows)));
  const lift = Array.from({ length: steps + 1 }, (_, k) => Math.sin((Math.PI * k) / steps));
  const spaced = (pitch: number) => lift.map((_, k) => (k * pitch) / steps);
  const bow = (depth: number, front: boolean) =>
    lift.map((f) => (front ? depth * f : -Math.min(depth * f, Math.max(0, back))));
  const shallowest = Math.min(SHALLOWEST, Math.max(0, back));
  const widest = bisect(0, arc, (p) => polyline(spaced(p), bow(shallowest, true)) <= arc);
  const behind = lift.map((f) => -Math.max(0, back) * f);
  const narrowest = bisect(0, widest, (p) => polyline(spaced(p), behind) < arc);
  const pitch = Math.min(widest, Math.max(narrowest, (extent - 2 * edge) / bows));
  const along = spaced(pitch);
  const solve = (front: boolean) =>
    bisect(0, arc, (depth) => polyline(along, bow(depth, front)) < arc);
  const depths = [solve(true), solve(false)] as const;
  const x = [0];
  const shape = [0];
  const eyelets = [edge];
  for (let b = 0; b < bows; b++) {
    const front = b % 2 === 0;
    const start = edge + b * pitch;
    const offsets = bow(depths[front ? 0 : 1], front);
    along.forEach((a, k) => {
      if (b > 0 && k === 0) return;
      x.push(start + a);
      shape.push(offsets[k] ?? 0);
    });
    eyelets.push(start + pitch);
  }
  const last = edge + bows * pitch;
  x.push(last + edge);
  shape.push(0);
  const out = (scale: number) => shape.map((v) => v * scale);
  const u = x.map((_, i) => polyline(x.slice(0, i + 1), shape.slice(0, i + 1)));
  return { x, out, u, eyelets, depth: Math.max(...depths) };
}

interface PanelSpec {
  end: number;
  toward: 1 | -1;
  extent: number;
  rod: RodPlace;
  top: number;
  bottom: number;
}

function curtainPanel(L: WindowLayout, s: number, p: PanelSpec): Part[] {
  const { o } = L;
  const onWall = p.rod.mount === -L.d / 2;
  const back = p.rod.mount - (onWall ? o.boardOverhang : 0) - p.rod.t;
  const wave = eyeletWave(o.curtainFabric, p.extent, back - BACK_CLEAR - LINING);
  const across = Math.max(1, wave.x.length - 1);
  const bands = Math.max(1, Math.min(CLOTH_ROWS, Math.floor(MOST_QUADS / across)));
  const rows = Array.from({ length: bands + 1 }, (_, r) => r / bands);
  const height = p.top - p.bottom;
  const faces = (inset: number) =>
    rows.map((r) => {
      const out = wave.out(1 - (1 - HEM_DEPTH) * r);
      const y = p.top - r * height;
      return wave.x.map((x, i): Vec3 => {
        const prev = Math.max(0, i - 1);
        const next = Math.min(wave.x.length - 1, i + 1);
        const dx = (wave.x[next] ?? x) - (wave.x[prev] ?? x);
        const dOut = (out[next] ?? 0) - (out[prev] ?? 0);
        const len = Math.hypot(dx, dOut) || 1;
        const [nx, nOut] = [dOut / len, -dx / len];
        const t = p.rod.t - ((out[i] ?? 0) + inset * nOut);
        return [p.end + p.toward * (x + inset * nx), y, s * t];
      });
    });
  const uvs = rows.map((r) => wave.u.map((u): Vec2 => [u, (1 - r) * height]));
  return [
    curtainFront(faces(0), uvs, o.curtainColor, L),
    sheet(faces(LINING), uvs, o.curtainLining, 'curtain', FABRIC),
  ];
}

interface RodEnds {
  from: number;
  to: number;
  sharedFrom: boolean;
  sharedTo: boolean;
}

function rodParts(L: WindowLayout, s: number, ends: RodEnds, rod: RodPlace): Part[] {
  const { from, to } = ends;
  const { o } = L;
  const z = (t: number) => s * t;
  const across = (x: number, length: number, diameter: number): Part => ({
    ...cylinder([x, rod.y, z(rod.t)], diameter, length, o.curtainRodColor, 'curtain'),
    rotationX: Math.PI / 2,
    rotationY: Math.PI / 2,
    material: LACQUER,
  });
  const parts = [across((from + to) / 2, to - from, ROD)];
  const capDiameter = Math.max(ROD, Math.min(CAP_DIAMETER, 2 * (rod.ceiling - rod.y)));
  const [outerFrom, outerTo] = [!ends.sharedFrom, !ends.sharedTo];
  if (outerFrom) parts.push(across(from - CAP / 2, CAP, capDiameter));
  if (outerTo) parts.push(across(to + CAP / 2, CAP, capDiameter));
  const bracket = (x: number) =>
    box(
      [x, rod.y, z((rod.t + rod.mount) / 2)],
      [BRACKET, BRACKET, Math.abs(rod.mount - rod.t)],
      o.curtainRodColor,
      'curtain',
      LACQUER,
    );
  const inset = Math.min(BRACKET_IN, (to - from) / 4);
  parts.push(bracket(outerFrom ? from + inset : from));
  parts.push(bracket(outerTo ? to - inset : to));
  return parts;
}

export function curtainParts(L: WindowLayout, s: number, ctx: PieceContext): Part[] {
  const { o, w, h } = L;
  const reach = (pier = Infinity) => Math.min(o.curtainRodReach, Math.max(0, pier));
  const from = -w / 2 - reach(ctx.pier?.before);
  const to = w / 2 + reach(ctx.pier?.after);
  const span = to - from;
  const toMiddle = (pier: number | undefined) => pier !== undefined && reach(pier) >= pier - 1e-9;
  const rod = curtainRod(L, ctx);
  const ends = {
    from,
    to,
    sharedFrom: toMiddle(ctx.pier?.before) && ctx.pier?.rodBefore === true,
    sharedTo: toMiddle(ctx.pier?.after) && ctx.pier?.rodAfter === true,
  };
  const parts = rodParts(L, s, ends, rod);
  const top = Math.max(rod.y, Math.min(rod.y + ROD / 2 + HEADING, rod.ceiling - UNDER_LID));
  const hem =
    ctx.sill !== undefined ? -h / 2 - ctx.sill + Math.max(OVER_FLOOR, o.curtainHem) : -h / 2 - 0.15;
  const bottom = Math.min(hem, top - SHORTEST_PANEL);
  const panel = (fromEnd: 1 | -1, room: number) => {
    const closedExtent = Math.max(0, room - MEET);
    const open = Math.min(closedExtent, STACKED * o.curtainFabric);
    const extent = open + (Math.min(closedExtent, o.curtainFabric) - open) * o.curtainClosed;
    return curtainPanel(L, s, {
      end: fromEnd > 0 ? to : from,
      toward: fromEnd > 0 ? -1 : 1,
      extent,
      rod,
      top,
      bottom,
    });
  };
  const leftEnd = s > 0 ? 1 : -1;
  if (o.curtain === 'both') parts.push(...panel(1, span / 2), ...panel(-1, span / 2));
  else parts.push(...panel(o.curtain === 'left' ? leftEnd : (-leftEnd as 1 | -1), span));
  return parts;
}

export function blindParts(L: WindowLayout, pane: SashPane, s: number, part: PartFn): Part[] {
  return L.o.blind === 'roller' ? rollerParts(L, pane, part) : pleatedParts(L, pane, s, part);
}

function pleatedParts(L: WindowLayout, pane: SashPane, s: number, part: PartFn): Part[] {
  const { o } = L;
  const { x, height, sashFace } = pane;
  const width = pane.width + 2 * PAST_GLASS;
  const back = sashFace;
  const front = sashFace - RAIL_DEPTH;
  const rail = Math.min(RAIL, height / 4);
  const top = height / 2;
  const drop = o.blindClosed * (height - rail);
  const railColor = shade(o.blindColor, -0.1);
  const parts = [
    part(x, top, back, front, [width, rail], railColor, 'blind', LACQUER),
    part(x, top - rail - drop, back, front, [width, rail], railColor, 'blind', LACQUER),
  ];
  if (drop < 1e-3) return parts;
  const mid = (back + front) / 2;
  const folds = Math.max(1, Math.round(drop / PLEAT));
  const upper = top - rail / 2;
  const zig = Array.from({ length: 2 * folds + 1 }, (_, k) => {
    const t = mid + ((k % 2 === 0 ? 1 : -1) * PLEAT_DEPTH) / 2;
    return [t, upper - (k * drop) / (2 * folds)] as const;
  });
  const outline = [
    ...zig.map(([t, y]): [number, number] => [-s * t, y]),
    ...zig.reverse().map(([t, y]): [number, number] => [-s * (t - CLOTH), y]),
  ];
  parts.push(
    extrude(
      [x, 0, 0],
      outline,
      width - 2 * PAST_GLASS,
      o.blindColor,
      'blind',
      Math.PI / 2,
      cloth(PLEATED_OPACITY),
    ),
  );
  const cordIn = Math.min(CORD_IN, width / 4);
  for (const side of [-1, 1]) {
    parts.push(
      part(
        x + side * (width / 2 - cordIn),
        upper - drop / 2,
        mid - CORD / 2,
        mid + CORD / 2,
        [CORD, drop],
        railColor,
        'blind',
        LACQUER,
      ),
    );
  }
  return parts;
}

function rollerParts(L: WindowLayout, pane: SashPane, part: PartFn): Part[] {
  const { o } = L;
  const { x, sashHeight, sashFace } = pane;
  const width = pane.width + 2 * PAST_GLASS;
  const cassette = Math.min(CASSETTE, sashHeight / 4);
  const top = sashHeight / 2 - cassette;
  const bar = Math.min(BAR, sashHeight / 4);
  const drop = o.blindClosed * (sashHeight - cassette - bar);
  const casing = shade(o.blindColor, -0.1);
  const clothFace = sashFace - ROLLER_OFF_SASH;
  const parts = [
    part(
      x,
      sashHeight / 2 - cassette / 2,
      sashFace,
      sashFace - CASSETTE_DEPTH,
      [width + 0.02, cassette],
      o.frameColor,
      'blind',
      LACQUER,
    ),
    part(
      x,
      top - drop - bar / 2,
      clothFace + 0.006,
      clothFace - 0.008,
      [width, bar],
      casing,
      'blind',
      LACQUER,
    ),
  ];
  if (drop > 1e-3) {
    parts.push(
      part(
        x,
        top - drop / 2,
        clothFace,
        clothFace - CLOTH,
        [width, drop],
        o.blindColor,
        'blind',
        cloth(ROLLER_OPACITY),
      ),
    );
  }
  return parts;
}

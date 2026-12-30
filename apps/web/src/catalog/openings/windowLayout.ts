import type { ParamValues } from '@my-home/shared';
import { FABRIC } from '../cabinet';
import { colorParam, numberParam, textured } from '../parts';
import type { Part, PieceContext } from '../types';

export type PartFn = (
  x: number,
  y: number,
  t1: number,
  t2: number,
  size: [number, number],
  color: string,
  role: Part['role'],
  material?: Part['material'],
) => Part;

export function windowOptions(values: ParamValues) {
  const glass = String(values.glazing) === 'frosted' ? 'frosted' : 'glass';
  return {
    frameColor: colorParam(values, 'frameColor'),
    handleSide: String(values.handleSide) === 'left' ? ('left' as const) : ('right' as const),
    boardColor: colorParam(values, 'boardColor'),
    shutter: String(values.shutter) as 'none' | 'outside' | 'inside',
    shutterClosed: clamp01(numberParam(values, 'shutterClosed')),
    shutterColor: colorParam(values, 'shutterColor'),
    curtain: String(values.curtain) as 'none' | 'both' | 'left' | 'right',
    curtainClosed: clamp01(numberParam(values, 'curtainClosed')),
    curtainColor: colorParam(values, 'curtainColor'),
    curtainHem: Math.max(0, numberParam(values, 'curtainHem')),
    curtainFabric: Math.max(0, numberParam(values, 'curtainFabric')),
    curtainLining: colorParam(values, 'curtainLining'),
    blind: String(values.blind) as 'none' | 'pleated' | 'roller',
    blindClosed: clamp01(numberParam(values, 'blindClosed')),
    blindColor: colorParam(values, 'blindColor'),
    frameWidth: numberParam(values, 'frameWidth'),
    frameDepth: numberParam(values, 'frameDepth'),
    sashWidth: numberParam(values, 'sashWidth'),
    sashDepth: numberParam(values, 'sashDepth'),
    frameSetback: numberParam(values, 'frameSetback'),
    glassDepth: numberParam(values, 'glassDepth'),
    glassColor: colorParam(values, `${glass}Color`),
    glassOpacity: numberParam(values, `${glass}Opacity`),
    handleColor: colorParam(values, 'handleColor'),
    boardThickness: numberParam(values, 'boardThickness'),
    boardOverhang: numberParam(values, 'boardOverhang'),
    sillColor: colorParam(values, 'sillColor'),
    sillOverhang: numberParam(values, 'sillOverhang'),
    shutterBoxHeight: numberParam(values, 'shutterBoxHeight'),
    shutterBoxDepth: numberParam(values, 'shutterBoxDepth'),
    curtainRodColor: colorParam(values, 'curtainRodColor'),
    curtainRodHeight: numberParam(values, 'curtainRodHeight'),
    curtainRodReach: Math.max(0, numberParam(values, 'curtainRodReach')),
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export type WindowLayout = ReturnType<typeof windowLayout>;

export function windowLayout(ctx: PieceContext, values: ParamValues) {
  const o = windowOptions(values);
  const { width: w, height: h, wallDepth: d } = ctx;
  const f = Math.min(o.frameWidth, w / 4, h / 4);
  const frameDepth = Math.min(o.frameDepth, d);
  const setback = Math.min(Math.max(o.frameSetback, 0), Math.max(0, d - frameDepth));
  const frameOuter = d / 2 - setback;
  const frameInner = frameOuter - frameDepth;
  const sashOuter = frameOuter - Math.min(0.01, frameDepth / 4);
  const sashInner = Math.max(-d / 2, sashOuter - o.sashDepth);
  const fabric = textured(FABRIC, values);
  return {
    o,
    w,
    h,
    d,
    f,
    frameDepth,
    setback,
    frameOuter,
    frameInner,
    sashOuter,
    sashInner,
    fabric,
  };
}

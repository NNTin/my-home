import type { ParamValues } from '../params';
import { defineType, type PlanPiece } from '../types';
import { choice, color, count, length } from './specs';

export const PARASOL_BASE = 1;

export const fireBowl = defineType({
  id: 'garden.fire-bowl',
  kind: 'outdoor',
  family: 'garden',
  name: 'Fire bowl',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#7a4a2e'),
    diameter: length(0.65, 0.4, 0.9),
    height: length(0.35, 0.25, 0.5),
    legs: count(3, 3, 4),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

const num = (values: ParamValues, key: string) => Number(values[key]);

export const parasol = defineType({
  id: 'garden.parasol',
  kind: 'outdoor',
  family: 'garden',
  name: 'Cantilever parasol',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    canopy: choice(['closed', 'open']),
    color: color('#8a8d8f'),
    frameColor: color('#33363a'),
    slabColor: color('#a3a19b'),
    width: length(3.5, 2.8, 4.5),
    depth: length(3, 2.2, 3.5),
    height: length(2.5, 2.2, 2.8),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  plan: (values): PlanPiece[] => [
    {
      center: [-num(values, 'width') / 2 + PARASOL_BASE / 2, 0],
      rotationY: 0,
      width: PARASOL_BASE,
      depth: PARASOL_BASE,
      height: num(values, 'height'),
    },
  ],
});

export const palingEdging = defineType({
  id: 'garden.paling-edging',
  kind: 'outdoor',
  family: 'garden',
  name: 'Paling edging',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8c8a83'),
    width: length(1, 0.3, 2.5),
    depth: length(0.03, 0.02, 0.05),
    height: length(0.28, 0.15, 0.45),
  },
  snapping: { wall: 'none' },
  footprint: 'none',
});

export const feederPost = defineType({
  id: 'garden.feeder-post',
  kind: 'outdoor',
  family: 'garden',
  name: 'Bird feeder post',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8a6a48'),
    tubColor: color('#1c1c1c'),
    feederColor: color('#4f7a56'),
    width: length(0.9, 0.6, 1.2),
    depth: length(0.5, 0.35, 0.6),
    height: length(2, 1.6, 2.4),
    feeders: count(2, 0, 2),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const gardenYard = [fireBowl, parasol, palingEdging, feederPost];

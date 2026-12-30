import { defineType } from '../types';
import { choice, color, count, fixedLength, fraction, length, number } from './specs';

const wallWindowParams = {
  frameColor: color('#f7f7f5'),
  sashes: count(1, 1, 4, { minWidth: 0.25, one: 'sash', other: 'sashes' }),
  handleSide: choice(['right', 'left']),
  glazing: choice(['clear', 'frosted']),
  boardColor: color('#ebe8e1'),
  shutter: choice(['none', 'outside', 'inside']),
  shutterClosed: fraction(0),
  shutterColor: color('#e9e6de'),
  curtain: choice(['none', 'both', 'left', 'right']),
  curtainClosed: fraction(0),
  curtainColor: color('#9ea596'),
  curtainHem: length(0, 0, 1.5),
  curtainFabric: length(1.4, 0.3, 4),
  curtainRodReach: length(0.25, 0, 0.6),
  blind: choice(['none', 'pleated', 'roller']),
  blindClosed: fraction(0),
  blindColor: color('#a9b1b8'),
  frameWidth: fixedLength(0.065),
  frameDepth: fixedLength(0.07),
  sashWidth: fixedLength(0.06),
  sashDepth: fixedLength(0.078),
  frameSetback: fixedLength(0.12),
  glassDepth: fixedLength(0.024),
  glassColor: color('#a8d4ff', 'design'),
  glassOpacity: number(0.35),
  frostedColor: color('#e6ebea', 'design'),
  frostedOpacity: number(0.92),
  handleColor: color('#e4e4e0', 'design'),
  boardThickness: fixedLength(0.03),
  boardOverhang: fixedLength(0.03),
  sillColor: color('#9c9fa3', 'design'),
  sillOverhang: fixedLength(0.05),
  shutterBoxHeight: fixedLength(0.2),
  shutterBoxDepth: fixedLength(0.18),
  curtainLining: color('#f2f0ea', 'design'),
  curtainRodColor: color('#2b2b2b', 'design'),
  curtainRodHeight: fixedLength(0.15),
};

const wallWindowAllowance = {
  sides: 0.65,
  above: 0.2,
  below: 0.15,
  front: 0.3,
  back: 0.18,
  toFloor: true,
  pastStep: true,
} as const;

const wallWindowPreview = { width: 1.2, height: 1.2, sill: 0.9, wallDepth: 0.36 };

export const casementWindow = defineType({
  id: 'window.casement',
  kind: 'openings',
  family: 'window',
  name: 'Casement window',
  placement: 'wall',
  openingTypes: ['window'],
  preview: wallWindowPreview,
  params: wallWindowParams,
  texture: 'The curtains',
  allowance: wallWindowAllowance,
});

export const tiltTurnWindow = defineType({
  id: 'window.tilt-turn',
  kind: 'openings',
  family: 'window',
  name: 'Tilt-and-turn window',
  placement: 'wall',
  openingTypes: ['window'],
  preview: wallWindowPreview,
  params: wallWindowParams,
  texture: 'The curtains',
  allowance: wallWindowAllowance,
});

export const roofWindow = defineType({
  id: 'window.roof',
  kind: 'openings',
  family: 'window',
  name: 'Roof window',
  placement: 'roof',
  preview: { width: 0.8, height: 1.2, sill: 0, wallDepth: 0.06 },
  params: {
    glassColor: color('#a8d4ff'),
    thickness: fixedLength(0.06),
    metalness: number(0.3),
    roughness: number(0.2),
  },
  allowance: { above: 0.01 },
});

export const windows = [casementWindow, tiltTurnWindow, roofWindow];

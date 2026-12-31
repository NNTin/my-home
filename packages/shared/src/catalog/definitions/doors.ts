import { defineType } from '../types';
import { choice, color, count, fixedLength, fraction, length, number } from './specs';

const doorFrameParams = {
  frameColor: color('#7b5a3c'),
  frameWidth: fixedLength(0.06),
  frameDepth: fixedLength(0.1),
};

const doorLeafParams = {
  leafColor: color('#d4c8b4'),
  hingeSide: choice(['left', 'right']),
  openAmount: fraction(1),
  handleColor: color('#b9bdc1'),
};

const doorLeafAllowance = {
  swing: true,
} as const;

export const interiorDoor = defineType({
  id: 'door.interior',
  kind: 'openings',
  family: 'door',
  name: 'Interior door',
  placement: 'wall',
  openingTypes: ['door'],
  preview: { width: 0.85, height: 2.0, sill: 0, wallDepth: 0.12 },
  params: {
    ...doorFrameParams,
    leaf: choice(['none', 'solid']),
    ...doorLeafParams,
    swingSide: choice(['left', 'right']),
    leafBoard: choice(['none', 'pegboard']),
    leafBoardWidth: length(0.74, 0.2, 1.2),
    leafBoardHeight: length(0.6, 0.2, 1.5),
    leafBoardTop: length(0.06, 0, 1),
    leafBoardSide: choice(['swing', 'other']),
  },
  allowance: { ...doorLeafAllowance, sides: 0.11 },
});

export const exteriorDoor = defineType({
  id: 'door.exterior',
  kind: 'openings',
  family: 'door',
  name: 'Exterior door',
  placement: 'wall',
  openingTypes: ['door'],
  preview: { width: 1.0, height: 2.1, sill: 0, wallDepth: 0.36 },
  params: {
    ...doorFrameParams,
    leaf: choice(['none', 'solid', 'three-pane']),
    ...doorLeafParams,
    leafColor: color('#f7f7f5'),
    frameAt: choice(['middle', 'inside']),
  },
  allowance: doorLeafAllowance,
});

export const frenchDoor = defineType({
  id: 'door.french',
  kind: 'openings',
  family: 'door',
  name: 'French door',
  placement: 'wall',
  openingTypes: ['french-door'],
  preview: { width: 1.0, height: 2.2, sill: 0, wallDepth: 0.36 },
  params: {
    frameColor: color('#f7f7f5'),
    leaves: count(1, 1, 3, { minWidth: 0.4, one: 'leaf', other: 'leaves' }),
    frameWidth: fixedLength(0.06),
    frameDepth: fixedLength(0.1),
    glassDepth: fixedLength(0.02),
    glassColor: color('#a8d4ff', 'design'),
    glassOpacity: number(0.35),
  },
  allowance: {
    front: 0.03,
    back: 0.03,
  },
});

export const garageDoor = defineType({
  id: 'door.garage',
  kind: 'openings',
  family: 'door',
  name: 'Garage door',
  placement: 'wall',
  openingTypes: ['garage-door'],
  preview: { width: 2.5, height: 2.1, sill: 0, wallDepth: 0.24 },
  params: {
    frameColor: color('#f7f7f5'),
    panelColor: color('#8a8d90'),
    frameWidth: fixedLength(0.06),
    frameDepth: fixedLength(0.1),
    panelDepth: fixedLength(0.04),
  },
});

export const doors = [interiorDoor, exteriorDoor, frenchDoor, garageDoor];

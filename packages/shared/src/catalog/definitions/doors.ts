import { defineType } from '../types';
import { choice, color, count, fixedLength, fraction, number } from './specs';

const doorFrameParams = {
  frameColor: color('Frame colour', '#7b5a3c'),
  frameWidth: fixedLength('Frame width', 0.06),
  frameDepth: fixedLength('Frame depth', 0.1),
};

const doorLeafParams = {
  leafColor: color('Leaf colour', '#d4c8b4'),
  hingeSide: choice('Hinges (seen from the side the door opens into)', {
    left: 'Left',
    right: 'Right',
  }),
  openAmount: fraction('Open amount', 1),
  handleColor: color('Handle colour', '#b9bdc1'),
};

const doorLeafAllowance = {
  swing: true,
  why: 'The leaf swings open, out of the wall by up to the width of its hole.',
} as const;

export const interiorDoor = defineType({
  id: 'door.interior',
  kind: 'openings',
  family: 'door',
  name: 'Interior door',
  description: 'A framed passage or a hinged single-leaf door between rooms.',
  icon: '🚪',
  placement: 'wall',
  openingTypes: ['door'],
  preview: { width: 0.85, height: 2.0, sill: 0, wallDepth: 0.12 },
  params: {
    ...doorFrameParams,
    leaf: choice('Leaf', { none: 'Frame only', solid: 'Solid' }),
    ...doorLeafParams,
    swingSide: choice('Opens to this side of the wall direction', {
      left: 'Left',
      right: 'Right',
    }),
  },
  allowance: doorLeafAllowance,
});

export const exteriorDoor = defineType({
  id: 'door.exterior',
  kind: 'openings',
  family: 'door',
  name: 'Exterior door',
  description: 'A framed passage or an inward-opening entrance door with a solid or glazed leaf.',
  icon: '🚪',
  placement: 'wall',
  openingTypes: ['door'],
  preview: { width: 1.0, height: 2.1, sill: 0, wallDepth: 0.36 },
  params: {
    ...doorFrameParams,
    leaf: choice('Leaf', { none: 'Frame only', solid: 'Solid', 'three-pane': 'Three panes' }),
    ...doorLeafParams,
    leafColor: color('Leaf colour', '#f7f7f5'),
  },
  allowance: doorLeafAllowance,
});

export const frenchDoor = defineType({
  id: 'door.french',
  kind: 'openings',
  family: 'door',
  name: 'French door',
  description: 'A glazed door down to the floor.',
  icon: '🚪',
  placement: 'wall',
  openingTypes: ['french-door'],
  preview: { width: 1.0, height: 2.2, sill: 0, wallDepth: 0.36 },
  params: {
    frameColor: color('Frame colour', '#f7f7f5'),
    leaves: count('Leaves', 1, 1, 3, { minWidth: 0.4, one: 'leaf', other: 'leaves' }),
    frameWidth: fixedLength('Frame width', 0.06),
    frameDepth: fixedLength('Frame depth', 0.1),
    glassDepth: fixedLength('Glass thickness', 0.02),
    glassColor: color('Glass colour', '#a8d4ff', 'design'),
    glassOpacity: number('Glass opacity', 0.35),
  },
  allowance: {
    front: 0.03,
    back: 0.03,
    why: 'In a wall thinner than the leaf, the handle stands out of it.',
  },
});

export const garageDoor = defineType({
  id: 'door.garage',
  kind: 'openings',
  family: 'door',
  name: 'Garage door',
  description: 'A closed garage door panel in a frame.',
  icon: '🚗',
  placement: 'wall',
  openingTypes: ['garage-door'],
  preview: { width: 2.5, height: 2.1, sill: 0, wallDepth: 0.24 },
  params: {
    frameColor: color('Frame colour', '#f7f7f5'),
    panelColor: color('Panel colour', '#8a8d90'),
    frameWidth: fixedLength('Frame width', 0.06),
    frameDepth: fixedLength('Frame depth', 0.1),
    panelDepth: fixedLength('Panel thickness', 0.04),
  },
});

export const doors = [interiorDoor, exteriorDoor, frenchDoor, garageDoor];

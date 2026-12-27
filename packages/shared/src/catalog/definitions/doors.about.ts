import type { TypeAbout } from '../about';

export const doorsAbout: Readonly<Record<string, TypeAbout>> = {
  'door.interior': {
    description: 'A framed passage or a hinged single-leaf door between rooms.',
    labels: {
      hingeSide: 'Hinges (seen from the side the door opens into)',
      swingSide: 'Opens to this side of the wall direction',
    },
    options: {
      leaf: { none: 'Frame only' },
    },
    allowance: 'The leaf swings open, out of the wall by up to the width of its hole.',
  },
  'door.exterior': {
    description: 'A framed passage or an inward-opening entrance door with a solid or glazed leaf.',
    labels: {
      hingeSide: 'Hinges (seen from the side the door opens into)',
    },
    options: {
      leaf: { none: 'Frame only', 'three-pane': 'Three panes' },
    },
    allowance: 'The leaf swings open, out of the wall by up to the width of its hole.',
  },
  'door.french': {
    description: 'A glazed door down to the floor.',
    labels: {
      glassDepth: 'Glass thickness',
    },
    allowance: 'In a wall thinner than the leaf, the handle stands out of it.',
  },
  'door.garage': {
    description: 'A closed garage door panel in a frame.',
    labels: {
      panelDepth: 'Panel thickness',
    },
  },
};

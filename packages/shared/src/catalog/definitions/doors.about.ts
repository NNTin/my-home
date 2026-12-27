import type { TypeAbout } from '../about';

export const doorsAbout: Readonly<Record<string, TypeAbout>> = {
  'door.interior': {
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
    labels: {
      hingeSide: 'Hinges (seen from the side the door opens into)',
    },
    options: {
      leaf: { none: 'Frame only', 'three-pane': 'Three panes' },
    },
    allowance: 'The leaf swings open, out of the wall by up to the width of its hole.',
  },
  'door.french': {
    labels: {
      glassDepth: 'Glass thickness',
    },
    allowance: 'In a wall thinner than the leaf, the handle stands out of it.',
  },
  'door.garage': {
    labels: {
      panelDepth: 'Panel thickness',
    },
  },
};

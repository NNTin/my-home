import type { TypeAbout } from '../about';

export const doorsAbout: Readonly<Record<string, TypeAbout>> = {
  'door.interior': {
    labels: {
      hingeSide: 'Hinges (seen from the side the door opens into)',
      swingSide: 'Opens to this side of the wall direction',
      leafBoard: 'Board on the leaf',
      leafBoardWidth: 'Board width',
      leafBoardHeight: 'Board height',
      leafBoardTop: 'Board below the leaf top',
      leafBoardSide: 'Board on the face',
    },
    options: {
      leaf: { none: 'Frame only' },
      leafBoardSide: { swing: 'The side the leaf opens to', other: 'The other side' },
    },
    allowance:
      'The leaf swings open, out of the wall by up to the width of its hole; a board on it stands out of its face, past the side of the hole once the leaf is open.',
  },
  'door.exterior': {
    labels: {
      hingeSide: 'Hinges (seen from the side the door opens into)',
      frameAt: 'Frame in the wall',
    },
    options: {
      leaf: { none: 'Frame only', 'three-pane': 'Three panes' },
      frameAt: { middle: 'In the middle', inside: 'At the inside face: a niche outside' },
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

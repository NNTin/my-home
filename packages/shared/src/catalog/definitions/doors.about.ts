import type { TypeAbout } from '../about';

export const doorsAbout: Readonly<Record<string, TypeAbout>> = {
  'door.interior': {
    description: 'A framed passage or a hinged single-leaf door between rooms.',
    labels: {
      frameColor: 'Frame colour',
      frameWidth: 'Frame width',
      frameDepth: 'Frame depth',
      leaf: 'Leaf',
      leafColor: 'Leaf colour',
      hingeSide: 'Hinges (seen from the side the door opens into)',
      openAmount: 'Open amount',
      handleColor: 'Handle colour',
      swingSide: 'Opens to this side of the wall direction',
    },
    options: {
      leaf: { none: 'Frame only', solid: 'Solid' },
      hingeSide: { left: 'Left', right: 'Right' },
      swingSide: { left: 'Left', right: 'Right' },
    },
    allowance: 'The leaf swings open, out of the wall by up to the width of its hole.',
  },
  'door.exterior': {
    description: 'A framed passage or an inward-opening entrance door with a solid or glazed leaf.',
    labels: {
      frameColor: 'Frame colour',
      frameWidth: 'Frame width',
      frameDepth: 'Frame depth',
      leaf: 'Leaf',
      leafColor: 'Leaf colour',
      hingeSide: 'Hinges (seen from the side the door opens into)',
      openAmount: 'Open amount',
      handleColor: 'Handle colour',
    },
    options: {
      leaf: { none: 'Frame only', solid: 'Solid', 'three-pane': 'Three panes' },
      hingeSide: { left: 'Left', right: 'Right' },
    },
    allowance: 'The leaf swings open, out of the wall by up to the width of its hole.',
  },
  'door.french': {
    description: 'A glazed door down to the floor.',
    labels: {
      frameColor: 'Frame colour',
      leaves: 'Leaves',
      frameWidth: 'Frame width',
      frameDepth: 'Frame depth',
      glassDepth: 'Glass thickness',
      glassColor: 'Glass colour',
      glassOpacity: 'Glass opacity',
    },
    allowance: 'In a wall thinner than the leaf, the handle stands out of it.',
  },
  'door.garage': {
    description: 'A closed garage door panel in a frame.',
    labels: {
      frameColor: 'Frame colour',
      panelColor: 'Panel colour',
      frameWidth: 'Frame width',
      frameDepth: 'Frame depth',
      panelDepth: 'Panel thickness',
    },
  },
};

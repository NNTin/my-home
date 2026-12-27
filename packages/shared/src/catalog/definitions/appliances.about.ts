import type { TypeAbout } from '../about';

export const appliancesAbout: Readonly<Record<string, TypeAbout>> = {
  'appliance.fridge-freezer': {
    description:
      'Freestanding; the doors are its front. The freezer is under the fridge or, side by side, beside it behind the narrower door.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      doors: 'Doors',
      freezer: 'Freezer door height',
      handleColor: 'Handle colour',
    },
    options: {
      doors: { 'over-under': 'Fridge over freezer', 'side-by-side': 'Side by side' },
    },
    allowance: 'The door handles.',
  },
  'appliance.microwave': {
    description: 'Freestanding, on the worktop; the door with its window is its front.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      glassColor: 'Window colour',
      panelColor: 'Control panel colour',
    },
    allowance: 'The window, the keys and the dial are on the door.',
  },
  'appliance.washing-machine': {
    description:
      'A front loader; from 1.2 m of height it is a column, a dryer stacked on the washing machine.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      doorColor: 'Door colour',
    },
    allowance: 'The dial stands out of the control panel.',
  },
  'appliance.satellite-dish': {
    description:
      'A dish on a bracket on an outer wall, its receiver on an arm in front of it. It hangs on the facade, outside the rooms.',
    labels: {
      color: 'Colour',
      diameter: 'Diameter',
      bracketColor: 'Bracket colour',
    },
  },
};

import type { TypeAbout } from '../about';

export const appliancesAbout: Readonly<Record<string, TypeAbout>> = {
  'appliance.fridge-freezer': {
    labels: {
      freezer: 'Freezer door height',
    },
    options: {
      doors: { 'over-under': 'Fridge over freezer' },
    },
    allowance: 'The door handles.',
  },
  'appliance.microwave': {
    labels: {
      glassColor: 'Window colour',
      panelColor: 'Control panel colour',
    },
    allowance: 'The window, the keys and the dial are on the door.',
  },
  'appliance.washing-machine': {
    allowance: 'The dial stands out of the control panel.',
  },
};

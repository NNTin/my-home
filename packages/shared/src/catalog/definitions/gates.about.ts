import type { TypeAbout } from '../about';

export const gatesAbout: Readonly<Record<string, TypeAbout>> = {
  'gate.swing': {
    description: 'A framed gate leaf between metal posts in a fence line.',
    labels: {
      postExtra: 'Post above the panel',
      panelDepth: 'Panel thickness',
      bay: 'Largest bay',
    },
    allowance: 'The posts stand beside and above the leaf, under caps wider than they are.',
  },
};

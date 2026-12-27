import type { TypeAbout } from '../about';

export const housePlantsAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.house-plant': {
    labels: {
      shape: 'Plant',
      diameter: 'Pot diameter',
      spread: 'Leaf spread',
      stand: 'Stand height',
    },
    options: {
      shape: { bush: 'Bushy', upright: 'Upright leaves', tree: 'Small tree on a stem' },
    },
    allowance:
      'The leaves spread past the pot, as wide as their own parameter allows; the footprint is the pot.',
  },
};

import type { TypeAbout } from '../about';

export const housePlantsAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.house-plant': {
    description:
      'A plant in a pot: bushy, with upright leaves, a small tree on one stem, or a cactus. It stands on the floor, on a low stand of its own, or raised onto a shelf, a ledge or a window board.',
    labels: {
      shape: 'Plant',
      leafColor: 'Leaf colour',
      potColor: 'Pot colour',
      standColor: 'Stand colour',
      diameter: 'Pot diameter',
      potHeight: 'Pot height',
      height: 'Height',
      spread: 'Leaf spread',
      stand: 'Stand height',
    },
    options: {
      shape: {
        bush: 'Bushy',
        upright: 'Upright leaves',
        tree: 'Small tree on a stem',
        cactus: 'Cactus',
      },
    },
    allowance:
      'The leaves spread past the pot, as wide as their own parameter allows; the footprint is the pot.',
  },
};

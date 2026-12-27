import type { TypeAbout } from '../about';

export const petsAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.cat-tree': {
    description:
      'Cat tree: a plywood base with a sisal mat, a sisal post at the back left carrying a round bed with a fabric rim, and a round cave with a cushion on top hung from the post beside it.',
    labels: {
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      bed: 'Top bed diameter',
      cave: 'Cave',
      woodColor: 'Plywood colour',
      sisalColor: 'Sisal colour',
      fabricColor: 'Fabric colour',
      plushColor: 'Plush colour',
      cushionColor: 'Cushion colour',
    },
    options: {
      cave: { round: 'Round cave', none: 'None' },
    },
  },
  'furniture.litter-box': {
    description:
      'Litter box: a dark tray with a pale high rim, lower at the front where the cat steps in, or covered by a hood with a round entrance at the front and a filter on top.',
    labels: {
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      style: 'Style',
      color: 'Tray colour',
      topColor: 'Rim or hood colour',
      litterColor: 'Litter colour',
    },
    options: {
      style: { open: 'Open, with a high rim', covered: 'Covered, with a hood' },
    },
  },
  'furniture.cat-bowls': {
    description: 'Food bowls side by side, each a white flared bowl with food in it.',
    labels: {
      width: 'Width',
      depth: 'Bowl diameter',
      height: 'Height',
      bowls: 'Bowls',
      color: 'Bowl colour',
      foodColor: 'Food colour',
    },
  },
  'furniture.cat-fountain': {
    description:
      'Drinking fountain: a square steel-grey tank under a brushed lid, the pump standing on the lid at the back and a lit window on the front.',
    labels: {
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      color: 'Tank colour',
      lidColor: 'Lid colour',
      lightColor: 'Window colour',
    },
  },
  'furniture.radiator-bed': {
    description:
      'Radiator bed: a cradle of wooden slats between two side boards in front of a radiator, hung from two hooks that reach back over the radiator to the wall.',
    labels: {
      width: 'Width',
      depth: 'Depth from the wall',
      height: 'Height',
      color: 'Wood colour',
    },
    shares: { 'fixture.radiator': 'The bed hangs on the radiator, its hooks over the top.' },
  },
  'furniture.scratching-mat': {
    description: 'A sisal scratching mat with a bound edge, fixed flat to a wall.',
    labels: {
      width: 'Width',
      height: 'Height',
      depth: 'Thickness',
      color: 'Sisal colour',
      borderColor: 'Edge colour',
    },
  },
};

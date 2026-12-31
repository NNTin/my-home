import type { TypeAbout } from '../about';

export const petsAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.cat-tree': {
    labels: {
      bed: 'Top bed diameter (compact)',
      basket: 'Basket (tower)',
      woodColor: 'Board colour',
      fabricColor: 'Plush colour',
    },
    options: {
      layout: {
        compact: 'Compact: one post, a round bed and a cave beside it',
        tower: 'Tower: posts, a lower platform, a cave, a basket and a bed on top',
      },
      cave: { round: 'Round cave', cube: 'Cube cave' },
      basket: {
        right: 'On the right of the tall post',
        left: 'On the left, the tree mirrored',
        none: 'No basket',
      },
    },
  },
  'furniture.litter-box': {
    labels: {
      color: 'Tray colour',
      topColor: 'Rim or hood colour',
    },
    options: {
      style: { open: 'Open, with a high rim', covered: 'Covered, with a hood' },
    },
  },
  'furniture.cat-bowls': {
    labels: {
      depth: 'Bowl diameter',
      color: 'Bowl colour',
    },
  },
  'furniture.cat-fountain': {
    labels: {
      color: 'Tank colour',
      lightColor: 'Window colour',
    },
  },
  'furniture.radiator-bed': {
    labels: {
      depth: 'Depth from the wall',
      color: 'Wood colour',
      rimColor: 'Tube ends and hooks colour',
    },
    options: {
      style: {
        cradle: 'Cradle, open slats between side boards',
        tube: 'Tube, slats around a cylinder open at the top',
      },
    },
    shares: { 'fixture.radiator': 'The bed hangs on the radiator, its hooks over the top.' },
  },
  'furniture.scratching-mat': {
    labels: {
      depth: 'Thickness',
      color: 'Sisal colour',
      borderColor: 'Edge colour',
    },
  },
};

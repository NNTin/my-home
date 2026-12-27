import type { TypeAbout } from '../about';

export const petsAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.cat-tree': {
    labels: {
      bed: 'Top bed diameter',
      woodColor: 'Plywood colour',
    },
    options: {
      cave: { round: 'Round cave' },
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

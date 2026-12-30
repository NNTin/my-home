import type { TypeAbout } from '../about';

export const gardenAbout: Readonly<Record<string, TypeAbout>> = {
  'garden.pergola': {
    labels: {
      height: 'Height at the facade',
      frontHeight: 'Height at the posts',
      post: 'Post size',
    },
    allowance: 'The rafters lie on the beams, and the roof sheet overhangs them.',
  },
  'garden.chair': {
    labels: {
      seat: 'Seat height',
    },
    shares: { 'garden.table': 'A chair is pushed in under the table top.' },
  },
  'garden.bench': {
    labels: {
      seat: 'Seat height',
    },
  },
  'garden.planter': {
    labels: {
      color: 'Pot colour',
      height: 'Pot height',
    },
    allowance: 'The plant, as tall as its own parameter allows.',
  },
  'garden.shrub': {
    allowance: 'A grown shape: the leaves do not reach the stated size everywhere.',
  },
  'garden.grass': {
    allowance: 'A grown shape: no blade points exactly along the line that is measured.',
  },
  'garden.hedge': {
    labels: {
      color: 'Leaf colour',
      width: 'Length',
    },
    allowance: 'A grown shape: the leaves do not reach the stated size everywhere.',
  },
  'garden.tree': {
    labels: {
      diameter: 'Crown diameter',
      trunkHeight: 'Clear trunk',
    },
    allowance: 'A grown shape: the crown does not reach the stated size everywhere.',
  },
  'garden.rock-pile': {
    labels: {
      color: 'Stone colour',
      width: 'Length',
    },
    allowance:
      'A piled shape: the stones are turned, so their corners do not reach the stated size everywhere.',
  },
  'garden.stepping-stone': {
    labels: {
      height: 'Thickness',
    },
  },
  'garden.log': {
    labels: {
      color: 'Bark colour',
      width: 'Length',
    },
  },
  'garden.bird-house': {
    labels: {
      color: 'Wood colour',
      diameter: 'Stand width',
    },
  },
  'garden.pillar': {
    labels: {
      color: 'Brick colour',
      diameter: 'Width',
    },
    allowance: 'The cap overhangs the shaft.',
  },
  'garden.kerb': {
    labels: {
      width: 'Length',
      depth: 'Thickness',
    },
  },
  'garden.raised-bed': {
    labels: { color: 'Wood colour' },
    allowance: 'The plants, as tall as their own parameter allows.',
  },
  'garden.fire-bowl': {
    labels: { color: 'Steel colour' },
  },
  'garden.parasol': {
    labels: {
      color: 'Canopy colour',
      width: 'Width, base to canopy edge',
      depth: 'Canopy width',
    },
  },
  'garden.paling-edging': {
    labels: {
      color: 'Wood colour',
      width: 'Length',
      depth: 'Thickness',
    },
  },
  'garden.feeder-post': {
    labels: {
      color: 'Wood colour',
      width: 'Crossbar length',
      depth: 'Tub width',
    },
  },
};

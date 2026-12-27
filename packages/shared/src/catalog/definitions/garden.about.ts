import type { TypeAbout } from '../about';

export const gardenAbout: Readonly<Record<string, TypeAbout>> = {
  'garden.pergola': {
    description:
      'Wooden posts and beams with a translucent corrugated roof that falls from the facade to the posts. Open: you walk and sit under it.',
    labels: {
      woodColor: 'Wood colour',
      roofColor: 'Roof colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height at the facade',
      frontHeight: 'Height at the posts',
      posts: 'Posts',
      post: 'Post size',
    },
    allowance: 'The rafters lie on the beams, and the roof sheet overhangs them.',
  },
  'garden.table': {
    description: 'Patio table: a dark metal frame with a glass top.',
    labels: {
      frameColor: 'Frame colour',
      topColor: 'Top colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
    },
  },
  'garden.chair': {
    description: 'Stackable patio chair: a dark metal frame with a mesh seat and a high backrest.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      seat: 'Seat height',
    },
    shares: { 'garden.table': 'A chair is pushed in under the table top.' },
  },
  'garden.bench': {
    description: 'A wooden slatted bench with a backrest, against a wall or free-standing.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      seat: 'Seat height',
    },
  },
  'garden.planter': {
    description: 'Tall pot (zinc, terracotta, …) with a plant in it, such as lavender.',
    labels: {
      color: 'Pot colour',
      plantColor: 'Plant colour',
      diameter: 'Diameter',
      height: 'Pot height',
      plantHeight: 'Plant height',
      shape: 'Shape',
    },
    options: {
      shape: { round: 'Round', square: 'Square' },
    },
    allowance: 'The plant, as tall as its own parameter allows.',
  },
  'garden.shrub': {
    description: 'A bush on the ground; with flowers it is a rose bush.',
    labels: {
      leafColor: 'Leaf colour',
      flowers: 'Flowers',
      flowerColor: 'Flower colour',
      diameter: 'Diameter',
      height: 'Height',
    },
    options: {
      flowers: { none: 'None', roses: 'Roses' },
    },
    allowance: 'A grown shape: the leaves do not reach the stated size everywhere.',
  },
  'garden.grass': {
    description: 'A clump of tall ornamental grass.',
    labels: {
      color: 'Colour',
      diameter: 'Diameter',
      height: 'Height',
    },
    allowance: 'A grown shape: no blade points exactly along the line that is measured.',
  },
  'garden.hedge': {
    description:
      'A clipped hedge in a straight run. Several in a row, or at an angle, follow a border.',
    labels: {
      color: 'Leaf colour',
      width: 'Length',
      depth: 'Depth',
      height: 'Height',
    },
    allowance: 'A grown shape: the leaves do not reach the stated size everywhere.',
  },
  'garden.tree': {
    description: 'A broadleaved tree: a trunk and a round crown. Open: you walk and sit under it.',
    labels: {
      leafColor: 'Leaf colour',
      trunkColor: 'Trunk colour',
      diameter: 'Crown diameter',
      height: 'Height',
      trunkHeight: 'Clear trunk',
    },
    allowance: 'A grown shape: the crown does not reach the stated size everywhere.',
  },
  'garden.rock-pile': {
    description:
      'Natural stones heaped without mortar: a rubble bank, a low dry-stone wall or a rockery.',
    labels: {
      color: 'Stone colour',
      width: 'Length',
      depth: 'Depth',
      height: 'Height',
    },
    allowance:
      'A piled shape: the stones are turned, so their corners do not reach the stated size everywhere.',
  },
  'garden.stepping-stone': {
    description: 'A round slab set into the lawn; you walk over it.',
    labels: {
      color: 'Colour',
      diameter: 'Diameter',
      height: 'Thickness',
    },
  },
  'garden.log': {
    description: 'A tree trunk section lying on the ground, as a decoration.',
    labels: {
      color: 'Bark colour',
      width: 'Length',
      diameter: 'Diameter',
    },
  },
  'garden.bird-house': {
    description: 'A wooden bird house with a two-tier roof on a three-legged stand.',
    labels: {
      color: 'Wood colour',
      roofColor: 'Roof colour',
      height: 'Height',
      diameter: 'Stand width',
    },
  },
  'garden.bin': {
    description:
      'A plastic waste bin on two wheels, its hinged lid and handle at the back; 240 litres by default.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      wheelColor: 'Wheel colour',
    },
  },
  'garden.pillar': {
    description:
      'A square pillar of clinker bricks with a concrete cap, at the end of a fence or beside a gate.',
    labels: {
      color: 'Brick colour',
      capColor: 'Cap colour',
      diameter: 'Width',
      height: 'Height',
    },
    allowance: 'The cap overhangs the shaft.',
  },
  'garden.kerb': {
    description:
      'A low concrete edging along a bed, a lawn or a drive, its top edges bevelled; you step over it.',
    labels: {
      color: 'Colour',
      width: 'Length',
      depth: 'Thickness',
      height: 'Height',
    },
  },
};

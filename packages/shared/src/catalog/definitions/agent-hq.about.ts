import type { TypeAbout } from '../about';

export const agentHqAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.laptop': {
    labels: {
      height: 'Height when open',
    },
  },
  'furniture.conference-table': {
    labels: {
      color: 'Top colour',
      width: 'Length',
      depth: 'Width',
    },
  },
  'furniture.workbench': {
    labels: {
      color: 'Top colour',
      boardColor: 'Pegboard colour',
      height: 'Worktop height',
    },
    options: {
      pegboard: { back: 'On its back, with tools' },
    },
    allowance: 'The pegboard and its tools stand on the back of the top.',
  },
  'furniture.coat-rack': {
    labels: {
      diameter: 'Foot diameter',
    },
  },
  'furniture.reception-counter': {
    labels: {
      color: 'Front colour',
      topColor: 'Ledge colour',
      height: 'Ledge height',
    },
  },
};

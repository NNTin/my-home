import type { TypeAbout } from '../about';

export const bedRoomAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.bed': {
    labels: {
      mattressColor: 'Sheet and cover colour',
    },
    allowance: 'The headboard and the pillows are above the mattress.',
  },
  'furniture.wardrobe': {
    labels: {
      mirrorDoor: 'Mirror door (from the left, 0: none)',
      mirrorWidth: 'Mirror door width',
    },
    options: {
      handles: { bar: 'Bar handles', none: 'None (push to open)' },
    },
    allowance: 'The door handles.',
  },
  'furniture.chest-of-drawers': {
    options: {
      fronts: { frosted: 'Frosted glass in a frame' },
    },
    allowance: 'The drawer pulls.',
  },
  'furniture.armchair': {
    labels: {
      seat: 'Seat height',
    },
    options: {
      style: { wing: 'Wing chair', stool: 'Footstool' },
    },
  },
  'furniture.floor-lamp': {
    options: {
      head: { dome: 'Dome uplighter' },
    },
  },
  'furniture.desk-lamp': {
    labels: {
      diameter: 'Foot diameter',
      reach: 'Reach of the arm',
    },
    allowance: 'The arm bends forward past the foot, by its reach.',
  },
};

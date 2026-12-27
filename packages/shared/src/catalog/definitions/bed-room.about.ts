import type { TypeAbout } from '../about';

export const bedRoomAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.bed': {
    description: 'Double bed; its head is its back, with a headboard or without.',
    labels: {
      color: 'Colour',
      width: 'Width',
      length: 'Length',
      height: 'Height',
      headboard: 'Headboard',
      mattressColor: 'Sheet and cover colour',
      pillowColor: 'Pillow colour',
    },
    options: {
      headboard: { panel: 'Panel', none: 'None' },
    },
    allowance: 'The headboard and the pillows are above the mattress.',
  },
  'furniture.wardrobe': {
    description:
      'Wardrobe with hinged doors, one of them a mirror if wanted; stands with its back to a wall.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      doors: 'Doors',
      mirrorDoor: 'Mirror door (from the left, 0: none)',
      mirrorWidth: 'Mirror door width',
      handles: 'Handles',
      mirrorColor: 'Mirror colour',
    },
    options: {
      handles: { bar: 'Bar handles', none: 'None (push to open)' },
    },
    allowance: 'The door handles.',
  },
  'furniture.chest-of-drawers': {
    description:
      'Chest of drawers on a recessed base, its fronts solid or of frosted glass in a frame; stands with its back to a wall.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      drawers: 'Drawers',
      fronts: 'Fronts',
      glassColor: 'Glass colour',
    },
    options: {
      fronts: { frosted: 'Frosted glass in a frame', solid: 'Solid' },
    },
    allowance: 'The drawer pulls.',
  },
  'furniture.armchair': {
    description:
      'Upholstered wing chair on short legs, or the footstool that goes with it; the backrest is its back.',
    labels: {
      color: 'Colour',
      style: 'Style',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      seat: 'Seat height',
      legColor: 'Leg colour',
    },
    options: {
      style: { wing: 'Wing chair', stool: 'Footstool' },
    },
  },
  'furniture.floor-lamp': {
    description:
      'Floor lamp on a round foot and a thin pole, with a dome uplighter or a ring as its head; drawn switched off.',
    labels: {
      color: 'Colour',
      head: 'Head',
      diameter: 'Diameter',
      height: 'Height',
    },
    options: {
      head: { dome: 'Dome uplighter', ring: 'Ring' },
    },
  },
};

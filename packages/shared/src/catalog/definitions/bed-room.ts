import { onTheSeat } from '../spots';
import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

export const bed = defineType({
  id: 'furniture.bed',
  kind: 'furniture',
  family: 'furniture',
  name: 'Bed',
  description: 'Double bed; its head is its back, with a headboard or without.',
  icon: '🛏️',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#8a6a4a'),
    width: length('Width', 1.6, 0.8, 2.2),
    length: length('Length', 2.0, 1.9, 2.2),
    height: fixedLength('Height', 0.5),
    headboard: choice('Headboard', { panel: 'Panel', none: 'None' }),
    mattressColor: color('Sheet and cover colour', '#f2efe8'),
    pillowColor: color('Pillow colour', '#ffffff'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.4, why: 'The headboard and the pillows are above the mattress.' },
});

export const wardrobe = defineType({
  id: 'furniture.wardrobe',
  kind: 'furniture',
  family: 'furniture',
  name: 'Wardrobe',
  description:
    'Wardrobe with hinged doors, one of them a mirror if wanted; stands with its back to a wall.',
  icon: '🚪',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#d9cbb3'),
    width: length('Width', 1.2, 0.5, 3.5),
    height: length('Height', 2.0, 1.6, 2.6),
    depth: length('Depth', 0.6, 0.35, 0.65),
    doors: count('Doors', 2, 1, 8),
    mirrorDoor: count('Mirror door (from the left, 0: none)', 0, 0, 8),
    mirrorWidth: length('Mirror door width', 0.5, 0.2, 0.6),
    handles: choice('Handles', { bar: 'Bar handles', none: 'None (push to open)' }),
    mirrorColor: color('Mirror colour', '#c5ced2', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.026, why: 'The door handles.' },
});

export const chestOfDrawers = defineType({
  id: 'furniture.chest-of-drawers',
  kind: 'furniture',
  family: 'furniture',
  name: 'Chest of drawers',
  description:
    'Chest of drawers on a recessed base, its fronts solid or of frosted glass in a frame; stands with its back to a wall.',
  icon: '🗄️',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#f1f0eb'),
    width: length('Width', 0.78, 0.4, 1.6),
    height: length('Height', 0.95, 0.5, 1.4),
    depth: length('Depth', 0.41, 0.3, 0.6),
    drawers: count('Drawers', 3, 1, 6),
    fronts: choice('Fronts', { frosted: 'Frosted glass in a frame', solid: 'Solid' }),
    glassColor: color('Glass colour', '#b4bcc1', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.02, why: 'The drawer pulls.' },
});

export const armchair = defineType({
  id: 'furniture.armchair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Armchair',
  description:
    'Upholstered wing chair on short legs, or the footstool that goes with it; the backrest is its back.',
  icon: '💺',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#7b7f86'),
    style: choice('Style', { wing: 'Wing chair', stool: 'Footstool' }),
    width: length('Width', 0.82, 0.4, 1.1),
    depth: length('Depth', 0.96, 0.35, 1.1),
    height: length('Height', 1.01, 0.35, 1.2),
    seat: fixedLength('Seat height', 0.44),
    legColor: color('Leg colour', '#3b2d24', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: (values) => (values.style === 'stool' ? [] : onTheSeat('read')(values)),
});

export const floorLamp = defineType({
  id: 'furniture.floor-lamp',
  kind: 'furniture',
  family: 'furniture',
  name: 'Floor lamp',
  description:
    'Floor lamp on a round foot and a thin pole, with a dome uplighter or a ring as its head; drawn switched off.',
  icon: '💡',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#222224'),
    head: choice('Head', { dome: 'Dome uplighter', ring: 'Ring' }),
    diameter: length('Diameter', 0.28, 0.2, 0.4),
    height: length('Height', 1.75, 1.2, 2.0),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

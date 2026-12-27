import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, fixedLength, length } from './specs';

export const fridgeFreezer = defineType({
  id: 'appliance.fridge-freezer',
  kind: 'furniture',
  family: 'appliance',
  name: 'Fridge-freezer',
  icon: '🧊',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b9bdc1'),
    width: length(0.6, 0.5, 0.95),
    height: length(1.85, 1.2, 2.05),
    depth: length(0.65, 0.55, 0.75),
    doors: choice(['over-under', 'side-by-side']),
    freezer: fixedLength(0.7),
    handleColor: color('#8e9296', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'cook'),
  allowance: { front: 0.03 },
});

export const microwave = defineType({
  id: 'appliance.microwave',
  kind: 'furniture',
  family: 'appliance',
  name: 'Microwave',
  icon: '📟',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.9,
  params: {
    color: color('#2a2a2a'),
    width: length(0.48, 0.4, 0.6),
    height: length(0.28, 0.24, 0.36),
    depth: length(0.38, 0.3, 0.5),
    glassColor: color('#111315', 'design'),
    panelColor: color('#5d6166', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.018 },
});

export const washingMachine = defineType({
  id: 'appliance.washing-machine',
  kind: 'furniture',
  family: 'appliance',
  name: 'Washing machine',
  icon: '🧺',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#f1f1ef'),
    width: length(0.6, 0.55, 0.7),
    height: length(0.85, 0.8, 1.8),
    depth: length(0.6, 0.45, 0.7),
    doorColor: color('#1d1e20', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.004 },
});

export const satelliteDish = defineType({
  id: 'appliance.satellite-dish',
  kind: 'furniture',
  family: 'appliance',
  name: 'Satellite dish',
  icon: '📡',
  category: 'Facade',
  placement: 'floor',
  mounting: 'wall',
  elevation: 2.4,
  params: {
    color: color('#c4c5bf'),
    diameter: length(0.8, 0.45, 1.2),
    bracketColor: color('#8e9296', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const appliances = [fridgeFreezer, microwave, washingMachine, satelliteDish];

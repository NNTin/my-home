import { defineType } from '../types';
import { color, length } from './specs';

export const composter = defineType({
  id: 'garden.composter',
  kind: 'outdoor',
  family: 'garden',
  name: 'Thermo-composter',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#1f2120'),
    hatchColor: color('#4f8a72'),
    width: length(0.8, 0.6, 1),
    depth: length(0.8, 0.6, 1),
    height: length(1, 0.8, 1.3),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const deckBox = defineType({
  id: 'garden.deck-box',
  kind: 'outdoor',
  family: 'garden',
  name: 'Deck box',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8f9597'),
    width: length(1.2, 0.8, 1.6),
    depth: length(0.5, 0.4, 0.8),
    height: length(0.6, 0.4, 0.9),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const raisedBed = defineType({
  id: 'garden.raised-bed',
  kind: 'outdoor',
  family: 'garden',
  name: 'Raised bed on legs',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b98257'),
    plantColor: color('#6f8a5a'),
    width: length(0.8, 0.5, 1.6),
    depth: length(0.5, 0.35, 0.8),
    height: length(0.8, 0.5, 1),
    plantHeight: length(0.2, 0, 0.6),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.6 },
});

export const gardenBoxes = [composter, deckBox, raisedBed];

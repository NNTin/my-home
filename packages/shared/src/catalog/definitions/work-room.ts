import { cubeCells, cubeInserts, NO_INSERTS, trayCells } from '../cells';
import { inFront } from '../spots';
import { defineType, type TypeDefinition } from '../types';
import { choice, color, count, length } from './specs';

const WHITE = '#f2f1ec';
const BRASS = '#c9a04a';
const RGB_WHITE = '#ffffff';

const cubeFrame = {
  color: color(WHITE),
  width: length(0.77, 0.4, 1.5),
  height: length(1.47, 0.4, 2.0),
  depth: length(0.39, 0.3, 0.45),
  columns: count(2, 1, 4),
  rows: count(4, 1, 5),
};

const tower = <const Id extends string>(
  type: Omit<TypeDefinition<Id>, 'kind' | 'family' | 'placement' | 'mounting'>,
) =>
  defineType({
    ...type,
    kind: 'furniture',
    family: 'furniture',
    placement: 'floor',
    mounting: 'floor',
    snapping: { wall: 'back' },
    footprint: 'rectangle',
  });

export const cubeTowerDoors = tower({
  id: 'furniture.cube-tower-doors',
  name: 'Cube tower with inserts',
  category: 'Work room',
  params: {
    ...cubeFrame,
    glassRows: count(2, 0, 5),
    drawerRows: count(1, 0, 5),
    doorRows: count(1, 0, 5),
    knobColor: color('#c4c4c0', 'design'),
    glassColor: color('#dcebea', 'design'),
  },
  allowance: { front: 0.02 },
  cells: (values) => cubeCells(values, cubeInserts(values)),
});

export const cubeTowerOpen = tower({
  id: 'furniture.cube-tower-open',
  name: 'Open cube tower',
  category: 'Work room',
  params: cubeFrame,
  cells: (values) => cubeCells(values, NO_INSERTS),
});

export const desk = defineType({
  id: 'furniture.desk',
  kind: 'furniture',
  family: 'furniture',
  name: 'Desk',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#c9b18f'),
    width: length(1.4, 0.8, 2.2),
    depth: length(0.7, 0.5, 0.9),
    height: length(0.75, 0.62, 1.25),
    base: choice(['panels', 'sit-stand']),
    baseColor: color('#858889'),
    screenWidth: length(0, 0, 1.8),
    use: choice(['work', 'reading', 'console']),
    pedestal: choice(['right', 'left', 'none']),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: (values) =>
    inFront(
      'sit',
      ({ reading: 'read', console: 'monitor' } as const)[`${values.use}`] ?? 'code',
    )(values),
  allowance: { above: 0.34 },
});

export const hutch = defineType({
  id: 'furniture.hutch',
  kind: 'furniture',
  family: 'furniture',
  name: 'Hutch with LED strip',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color(WHITE),
    woodColor: color('#a07e56'),
    lightColor: color(RGB_WHITE),
    width: length(1.08, 0.8, 1.6),
    height: length(1.8, 1.4, 2.2),
    depth: length(0.41, 0.32, 0.55),
    worktop: length(0.9, 0.7, 1.0),
    upperDepth: length(0.23, 0.15, 0.32),
    upperHeight: length(0.38, 0.25, 0.55),
    handleColor: color(BRASS, 'design'),
    glassColor: color('#dcebea', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  light: { rgb: 'lightColor' },
});

export const printerCabinet = defineType({
  id: 'furniture.printer-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Low cabinet with LED strip',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color(WHITE),
    lightColor: color(RGB_WHITE),
    width: length(0.9, 0.6, 1.2),
    height: length(0.63, 0.45, 0.9),
    depth: length(0.42, 0.3, 0.6),
    openSide: choice(['right', 'left']),
    strip: choice(['back', 'under', 'none']),
    knobColor: color(BRASS, 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03 },
  light: { rgb: 'lightColor' },
});

export const storageTray = defineType({
  id: 'furniture.storage-tray',
  kind: 'furniture',
  family: 'furniture',
  name: 'Storage tray',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color(WHITE),
    width: length(0.3, 0.1, 0.6),
    depth: length(0.3, 0.1, 0.6),
    height: length(0.06, 0.02, 0.2),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  cells: trayCells,
});

export const workRoom = [hutch, cubeTowerDoors, cubeTowerOpen, printerCabinet, storageTray];

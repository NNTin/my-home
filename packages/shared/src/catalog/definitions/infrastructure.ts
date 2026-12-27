import { inFront } from '../spots';
import { defineType, type TypeDefinition } from '../types';
import { AUTOMATION_BOARD_DEPTH, SCREEN_WALL_DEPTH } from './furniture-sizes';
import { color, count, fixedLength, length } from './specs';

const infrastructure = <const Id extends string>(
  type: Omit<TypeDefinition<Id>, 'kind' | 'family' | 'placement' | 'category' | 'footprint'>,
) =>
  defineType({
    ...type,
    kind: 'furniture',
    family: 'furniture',
    placement: 'floor',
    category: 'Infrastructure',
    footprint: 'rectangle',
  });

const ledColor = color('#3ddc84', 'design');

export const serverRack = infrastructure({
  id: 'furniture.server-rack',
  name: 'Server rack',
  icon: '🗄️',
  mounting: 'floor',
  params: {
    color: color('#23272d'),
    serverColor: color('#3a4048'),
    width: fixedLength(0.6),
    depth: length(1.0, 0.8, 1.2),
    height: length(2.0, 1.2, 2.2),
    servers: count(12, 1, 40),
    serverHeight: count(2, 1, 4),
    ledColor,
  },
  snapping: { wall: 'none' },
  spots: inFront('stand', 'operate'),
});

export const networkCabinet = infrastructure({
  id: 'furniture.network-cabinet',
  name: 'Network cabinet',
  icon: '🔌',
  mounting: 'floor',
  params: {
    color: color('#2d3238'),
    deviceColor: color('#4a5058'),
    width: fixedLength(0.6),
    depth: length(0.6, 0.45, 0.8),
    height: length(1.2, 0.6, 2.0),
    patchPanels: count(2, 0, 6),
    switches: count(2, 1, 6),
    routers: count(1, 0, 3),
    ledColor,
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate'),
});

export const routerShelf = infrastructure({
  id: 'furniture.router-shelf',
  name: 'Router shelf',
  icon: '📡',
  mounting: 'floor',
  params: {
    color: color('#5a6068'),
    routerColor: color('#e8e8e4'),
    width: length(1.0, 0.5, 1.6),
    depth: length(0.4, 0.3, 0.5),
    height: length(0.9, 0.5, 1.4),
    levels: count(3, 1, 4),
    routers: count(4, 1, 12),
    ledColor,
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate'),
});

export const screenWall = infrastructure({
  id: 'furniture.screen-wall',
  name: 'Screen wall',
  icon: '📺',
  mounting: 'wall',
  elevation: 0.9,
  params: {
    color: color('#1b1c1e'),
    screenColor: color('#2b4a6b'),
    width: length(2.4, 0.8, 6.0),
    height: length(1.1, 0.4, 2.2),
    depth: fixedLength(SCREEN_WALL_DEPTH),
    rows: count(2, 1, 4),
    columns: count(3, 1, 6),
  },
  snapping: { wall: 'back' },
});

export const storageArray = infrastructure({
  id: 'furniture.storage-array',
  name: 'Storage array',
  icon: '💽',
  mounting: 'floor',
  params: {
    color: color('#23272d'),
    driveColor: color('#8a9099'),
    width: fixedLength(0.6),
    depth: length(0.8, 0.6, 1.2),
    height: length(1.6, 0.8, 2.2),
    enclosures: count(4, 1, 12),
    enclosureHeight: count(2, 1, 4),
    ledColor,
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate'),
});

export const backupShelf = infrastructure({
  id: 'furniture.backup-shelf',
  name: 'Backup shelf',
  icon: '📼',
  mounting: 'floor',
  params: {
    color: color('#5a6068'),
    boxColor: color('#2f3a48'),
    width: length(1.2, 0.6, 2.0),
    depth: length(0.4, 0.3, 0.5),
    height: length(1.2, 0.6, 2.0),
    levels: count(3, 1, 5),
    boxes: count(6, 1, 12),
    ledColor,
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate'),
});

export const automationBoard = infrastructure({
  id: 'furniture.automation-board',
  name: 'Automation board',
  icon: '🧩',
  mounting: 'wall',
  elevation: 0.9,
  params: {
    color: color('#f2f1ec'),
    nodeColor: color('#4f7cac'),
    lineColor: color('#5a6068', 'design'),
    width: length(1.6, 0.6, 3.0),
    height: length(0.9, 0.4, 1.4),
    depth: fixedLength(AUTOMATION_BOARD_DEPTH),
    nodes: count(8, 2, 16),
    rows: count(2, 1, 4),
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate', 0.5),
});

export const cableTray = infrastructure({
  id: 'furniture.cable-tray',
  name: 'Cable tray',
  icon: '➖',
  mounting: 'wall',
  elevation: 2.2,
  params: {
    color: color('#9aa0a6'),
    width: length(3.0, 0.6, 8.0),
    depth: length(0.3, 0.1, 0.6),
    height: fixedLength(0.06),
  },
  snapping: { wall: 'back' },
});

export const ups = infrastructure({
  id: 'furniture.ups',
  name: 'UPS',
  icon: '🔋',
  mounting: 'floor',
  params: {
    color: color('#2d3238'),
    moduleColor: color('#454b53'),
    width: length(0.6, 0.4, 0.8),
    depth: length(0.8, 0.5, 1.0),
    height: length(1.4, 0.8, 2.0),
    modules: count(4, 1, 8),
    ledColor,
  },
  snapping: { wall: 'back' },
  spots: inFront('stand', 'operate'),
});

export const infrastructureTypes = [
  serverRack,
  networkCabinet,
  routerShelf,
  screenWall,
  storageArray,
  backupShelf,
  automationBoard,
  cableTray,
  ups,
];

import type { StatusElement, StatusOf } from '../status';
import { AUTOMATION_BOARD_DEPTH, SCREEN_WALL_BEZEL, SCREEN_WALL_DEPTH } from './furniture-sizes';
import {
  automationLayout,
  backupLayout,
  cabinetLayout,
  LED,
  ledAt,
  ledY,
  NODE_DEPTH,
  rackLayout,
  ROUTER,
  routerShelfLayout,
  screenWallLayout,
  sizeOf,
  storageLayout,
  upsLayout,
} from './infrastructure-layout';

export const infrastructureStatus: Readonly<Record<string, StatusOf>> = {
  'furniture.server-rack': (values) => {
    const { width, depth } = sizeOf(values);
    return rackLayout(values).slots.map((slot): StatusElement => ({
      id: `unit-${slot.bottom}`,
      kind: 'unit',
      at: ledAt(width, depth, ledY(slot)),
    }));
  },
  'furniture.network-cabinet': (values) => {
    const { width, depth } = sizeOf(values);
    return cabinetLayout(values)
      .devices.filter((d) => d.kind !== 'patch')
      .map((d): StatusElement => ({
        id: `${d.kind}-${d.n}`,
        kind: 'device',
        at: ledAt(width, depth, ledY(d)),
      }));
  },
  'furniture.router-shelf': (values) => {
    const { routers, size } = routerShelfLayout(values);
    return routers.map((r): StatusElement => ({
      id: `router-${r.n}`,
      kind: 'device',
      at: [
        r.x - size / 4,
        r.y - ROUTER.height / 2 + LED.size / 2,
        ROUTER.depth / 2 + LED.depth / 2,
      ],
    }));
  },
  'furniture.screen-wall': (values) =>
    screenWallLayout(values).map((cell): StatusElement => ({
      id: `screen-${cell.row}-${cell.column}`,
      kind: 'screen',
      at: [cell.x, cell.y, SCREEN_WALL_DEPTH / 2 - 0.001],
      size: [cell.width - 2 * SCREEN_WALL_BEZEL, cell.height - 2 * SCREEN_WALL_BEZEL],
    })),
  'furniture.storage-array': (values) => {
    const { width, depth } = sizeOf(values);
    return storageLayout(values).enclosures.map((e): StatusElement => ({
      id: `enclosure-${e.n}`,
      kind: 'unit',
      at: ledAt(width, depth, ledY(e)),
    }));
  },
  'furniture.backup-shelf': (values) => {
    const { depth } = sizeOf(values);
    const { box, boxes } = backupLayout(values);
    return boxes.map((b): StatusElement => ({
      id: `box-${b.level}-${b.n}`,
      kind: 'box',
      at: [b.x, b.y - box.height / 2 + LED.size / 2, depth / 2 - 0.02 + LED.depth / 2],
    }));
  },
  'furniture.automation-board': (values) =>
    automationLayout(values).map((node): StatusElement => ({
      id: `node-${node.n}`,
      kind: 'node',
      at: [node.x, node.y, AUTOMATION_BOARD_DEPTH / 2 - NODE_DEPTH / 2],
    })),
  'furniture.ups': (values) => {
    const { width, depth } = sizeOf(values);
    return upsLayout(values).modules.map((m): StatusElement => ({
      id: `module-${m.n}`,
      kind: 'module',
      at: [-width / 2 + 0.05, m.y, depth / 2 - LED.depth / 2],
    }));
  },
};

import type { ParamValues } from '../params';

export const RACK_UNIT = 0.04445;
export const RACK = { plinth: 0.1, top: 0.06, side: 0.04, door: 0.025 } as const;
export const LED = { size: 0.012, depth: 0.006, inset: 0.03 } as const;
export const ROUTER = { width: 0.22, depth: 0.15, height: 0.04 } as const;
export const BOARD_THICKNESS = 0.025;
export const SHELF_POST = 0.025;
export const SCREEN_WALL_DEPTH = 0.08;
export const AUTOMATION_BOARD_DEPTH = 0.03;
export const NODE_DEPTH = 0.012;

const numberOf = (values: ParamValues, key: string, fallback = 0) => {
  const value = values[key];
  return typeof value === 'number' ? value : fallback;
};
const whole = (values: ParamValues, key: string, min = 0) =>
  Math.max(min, Math.round(numberOf(values, key)));
export const sizeOf = (values: ParamValues) => ({
  width: numberOf(values, 'width'),
  depth: numberOf(values, 'depth'),
  height: numberOf(values, 'height'),
});

export const rackUnits = (height: number) =>
  Math.max(1, Math.floor((height - RACK.plinth - RACK.top) / RACK_UNIT + 1e-9));
export const unitY = (bottom: number, size: number) =>
  RACK.plinth + (bottom - 1 + size / 2) * RACK_UNIT;
export const rackFront = (depth: number) => depth / 2 - RACK.door;
export const ledY = (slot: Pick<RackSlot, 'y' | 'size'>) =>
  slot.y - (slot.size * RACK_UNIT) / 2 + LED.size / 2;
export const ledAt = (width: number, depth: number, y: number): [number, number, number] => [
  -width / 2 + RACK.side + LED.inset,
  y,
  rackFront(depth) + LED.depth / 2,
];

export interface RackSlot {
  bottom: number;
  size: number;
  y: number;
}

export function rackLayout(values: ParamValues) {
  const { height } = sizeOf(values);
  const units = rackUnits(height);
  const size = Math.min(4, whole(values, 'serverHeight', 1));
  const servers = Math.min(whole(values, 'servers'), Math.floor((units - 1) / size));
  const slots = Array.from({ length: servers }, (_, i): RackSlot => {
    const bottom = 2 + i * size;
    return { bottom, size, y: unitY(bottom, size) };
  });
  return { units, slots, filled: 1 + servers * size };
}

export type CabinetDeviceKind = 'patch' | 'switch' | 'router';

export interface CabinetDevice extends RackSlot {
  kind: CabinetDeviceKind;
  n: number;
}

export function cabinetLayout(values: ParamValues): { units: number; devices: CabinetDevice[] } {
  const units = rackUnits(sizeOf(values).height);
  const order: [CabinetDeviceKind, number, number][] = [
    ['patch', whole(values, 'patchPanels'), 1],
    ['switch', whole(values, 'switches'), 1],
    ['router', whole(values, 'routers'), 2],
  ];
  const devices: CabinetDevice[] = [];
  let top = units;
  for (const [kind, total, size] of order)
    for (let n = 1; n <= total && top - size + 1 >= 1; n++) {
      const bottom = top - size + 1;
      devices.push({ kind, n, bottom, size, y: unitY(bottom, size) });
      top -= size;
    }
  return { units, devices };
}

export function storageLayout(values: ParamValues) {
  const units = rackUnits(sizeOf(values).height);
  const size = Math.min(4, whole(values, 'enclosureHeight', 1));
  const total = Math.min(whole(values, 'enclosures'), Math.floor((units - 1) / size));
  return {
    units,
    enclosures: Array.from({ length: total }, (_, i): RackSlot & { n: number } => {
      const bottom = 2 + i * size;
      return { n: i + 1, bottom, size, y: unitY(bottom, size) };
    }),
  };
}

export function shelfBoards(height: number, levels: number): number[] {
  return Array.from({ length: levels }, (_, i) => 0.04 + (i * (height - 0.04)) / levels);
}

export interface ShelfItem {
  level: number;
  n: number;
  x: number;
  y: number;
}

export function routerShelfLayout(values: ParamValues) {
  const { width, height } = sizeOf(values);
  const levels = whole(values, 'levels', 1);
  const total = whole(values, 'routers');
  const perLevel = Math.max(1, Math.ceil(total / levels));
  const boards = shelfBoards(height, levels);
  const inner = width - 2 * SHELF_POST;
  const size = Math.min(ROUTER.width, (inner / perLevel) * 0.9);
  const gap = (height - 0.04) / levels;
  const room = Math.min(0.12, gap - 1.5 * BOARD_THICKNESS - ROUTER.height - 0.03);
  const antenna = room >= 0.02 ? room : 0;
  const routers = Array.from({ length: total }, (_, i): ShelfItem => {
    const level = Math.floor(i / perLevel);
    const column = i % perLevel;
    return {
      level: level + 1,
      n: i + 1,
      x: -inner / 2 + (column + 0.5) * (inner / perLevel),
      y: (boards[level] ?? 0) + BOARD_THICKNESS / 2 + ROUTER.height / 2,
    };
  });
  return { boards, routers, size, antenna };
}

export function backupLayout(values: ParamValues) {
  const { width, height } = sizeOf(values);
  const levels = whole(values, 'levels', 1);
  const perLevel = whole(values, 'boxes', 1);
  const boards = shelfBoards(height, levels);
  const gap = (height - 0.04) / levels;
  const pitch = (width - 2 * RACK.side) / perLevel;
  const box = { width: pitch * 0.8, height: Math.min(0.3, gap - 1.5 * BOARD_THICKNESS - 0.03) };
  const boxes = boards.flatMap((board, level) =>
    Array.from({ length: perLevel }, (_, i): ShelfItem => ({
      level: level + 1,
      n: i + 1,
      x: -width / 2 + RACK.side + (i + 0.5) * pitch,
      y: board + BOARD_THICKNESS / 2 + box.height / 2,
    })),
  );
  return { boards, box, boxes };
}

export interface GridCell {
  row: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function screenWallLayout(values: ParamValues): GridCell[] {
  const { width, height } = sizeOf(values);
  const rows = whole(values, 'rows', 1);
  const columns = whole(values, 'columns', 1);
  const cell = { width: width / columns, height: height / rows };
  return Array.from({ length: rows * columns }, (_, i) => {
    const row = Math.floor(i / columns);
    const column = i % columns;
    return {
      row: row + 1,
      column: column + 1,
      x: -width / 2 + (column + 0.5) * cell.width,
      y: height - (row + 0.5) * cell.height,
      ...cell,
    };
  });
}

export interface BoardNode {
  n: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function automationLayout(values: ParamValues): BoardNode[] {
  const { width, height } = sizeOf(values);
  const total = whole(values, 'nodes', 1);
  const rows = Math.min(total, whole(values, 'rows', 1));
  const columns = Math.ceil(total / rows);
  const cell = { width: (width - 0.1) / columns, height: (height - 0.1) / rows };
  return Array.from({ length: total }, (_, i) => {
    const row = Math.floor(i / columns);
    const step = i % columns;
    const column = row % 2 === 0 ? step : columns - 1 - step;
    return {
      n: i + 1,
      x: -width / 2 + 0.05 + (column + 0.5) * cell.width,
      y: height - 0.05 - (row + 0.5) * cell.height,
      width: cell.width * 0.55,
      height: cell.height * 0.4,
    };
  });
}

export function upsLayout(values: ParamValues) {
  const { height } = sizeOf(values);
  const total = whole(values, 'modules', 1);
  const bay = (height * 0.6 - 0.1) / total;
  return {
    display: { y: height * 0.8, width: 0.2, height: 0.1 },
    modules: Array.from({ length: total }, (_, i) => ({
      n: i + 1,
      y: 0.1 + (i + 0.5) * bay,
      height: bay,
    })),
  };
}

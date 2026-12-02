import { describe, expect, it } from 'vitest';
import { furniture } from '../catalog/furniture';
import { mockHome } from '../test/fixtures';
import type { EditorItem } from './item';
import {
  createContext,
  createItem,
  defaultSettings,
  duplicateItem,
  errorKeys,
  errorsIn,
  moveItem,
  relocateItem,
  rotateItem,
  setElevation,
  setMounting,
  setRotation,
  type EditorContext,
  type Operation,
} from './operations';

const TYPES = [
  'furniture.bed',
  'furniture.chair',
  'furniture.dining-table',
  'furniture.sofa',
  'furniture.wardrobe',
  'furniture.storage-shelf',
  'kitchen.base-cabinet',
  'kitchen.wall-cabinet',
  'appliance.microwave',
  'fixture.downlight',
  'fixture.radiator',
];
const ROOMS = mockHome.rooms.filter((r) => r.levelId === 'souterrain').map((r) => r.id);
const MOUNTINGS = ['floor', 'wall', 'ceiling'] as const;

const contexts: EditorContext[] = [
  createContext(mockHome, furniture),
  createContext(mockHome, furniture, { ...defaultSettings, grid: false, wallSnap: false }),
  createContext(mockHome, furniture, { ...defaultSettings, rotationStep: 0 }),
];

function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    between: (min: number, max: number) => min + next() * (max - min),
    pick: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!,
  };
}

type Step = { name: string; outcome: Operation; replaces?: string };

function step(
  r: ReturnType<typeof random>,
  ctx: EditorContext,
  items: EditorItem[],
  id: string,
): Step {
  const kind = items.length === 0 ? 'create' : r.pick(OPERATIONS);
  const item = items.length > 0 ? r.pick(items) : undefined;
  const target: [number, number] = [r.between(-5.5, 5.5), r.between(-4.5, 4.5)];
  switch (kind) {
    case 'create':
      return {
        name: kind,
        outcome: createItem(ctx, items, {
          id,
          typeId: r.pick(TYPES),
          levelId: 'souterrain',
          roomId: r.pick(ROOMS),
        }),
      };
    case 'duplicate':
      return { name: kind, outcome: duplicateItem(ctx, items, item!, id) };
    case 'move':
      return { name: kind, outcome: moveItem(ctx, items, item!, target), replaces: item!.id };
    case 'rotate':
      return {
        name: kind,
        outcome: rotateItem(ctx, items, item!, r.pick([-1, 1, 2])),
        replaces: item!.id,
      };
    case 'turn':
      return {
        name: kind,
        outcome: setRotation(ctx, items, item!, r.between(-Math.PI, Math.PI)),
        replaces: item!.id,
      };
    case 'elevate':
      return {
        name: kind,
        outcome: setElevation(ctx, items, item!, r.between(-0.2, 2.8)),
        replaces: item!.id,
      };
    case 'mount':
      return {
        name: kind,
        outcome: setMounting(ctx, items, item!, r.pick(MOUNTINGS)),
        replaces: item!.id,
      };
    case 'relocate':
      return {
        name: kind,
        outcome: relocateItem(ctx, items, item!, 'souterrain', r.pick(ROOMS)),
        replaces: item!.id,
      };
  }
}

const OPERATIONS = [
  'create',
  'duplicate',
  'move',
  'move',
  'move',
  'rotate',
  'turn',
  'elevate',
  'mount',
  'relocate',
] as const;

const keysOf = (ctx: EditorContext, items: EditorItem[]) => errorsIn(ctx, items).flatMap(errorKeys);

function run(seed: number, start: EditorItem[], steps: number) {
  const r = random(seed);
  let items = start;
  const counts = { accepted: 0, refused: 0 };
  for (let n = 0; n < steps; n++) {
    const ctx = r.pick(contexts);
    const before = new Set(keysOf(ctx, items));
    const { name, outcome, replaces } = step(r, ctx, items, `piece-${seed}-${n}`);
    if (!outcome.ok) {
      expect(outcome.reason, `seed ${seed}, step ${n}: ${name}`).not.toBe('');
      counts.refused++;
      continue;
    }
    counts.accepted++;
    items = replaces
      ? items.map((i) => (i.id === replaces ? outcome.item : i))
      : [...items, outcome.item];
    const added = keysOf(ctx, items).filter((key) => !before.has(key));
    expect(added, `seed ${seed}, step ${n}: ${name} of ${outcome.item.typeId}`).toEqual([]);
  }
  return { items, counts };
}

describe('the editor’s operations and the geometry check', () => {
  it('from an empty home, any operation is refused with a reason or its result passes the check', () => {
    const totals = { accepted: 0, refused: 0, pieces: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const { items, counts } = run(seed, [], 30);
      expect(errorsIn(contexts[0]!, items), `seed ${seed}`).toEqual([]);
      totals.accepted += counts.accepted;
      totals.refused += counts.refused;
      totals.pieces += items.length;
    }
    expect(totals.accepted).toBeGreaterThan(150);
    expect(totals.refused).toBeGreaterThan(40);
    expect(totals.pieces).toBeGreaterThan(40);
  });

  it('from pieces that stand wrong (written past the editor), no operation adds a problem', () => {
    for (let seed = 101; seed <= 106; seed++) {
      const r = random(seed);
      const wrong: EditorItem[] = Array.from({ length: 8 }, (_, n) => ({
        id: `wrong-${n}`,
        typeId: r.pick(TYPES),
        name: '',
        levelId: 'souterrain',
        position: { x: r.between(-6, 6), z: r.between(-5, 5) },
        rotationY: r.between(-Math.PI, Math.PI),
        mounting: r.pick(MOUNTINGS),
        elevation: r.between(0, 2.5),
        params: {},
      }));
      expect(errorsIn(contexts[0]!, wrong).length, `seed ${seed}`).toBeGreaterThan(0);
      run(seed, wrong, 25);
    }
  });
});

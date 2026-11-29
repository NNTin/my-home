import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Model = { [key: string]: Json };
type Entry = { id: string; [key: string]: Json };

const home = (): Model =>
  JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8'));

const field = (item: Json | undefined, key: string): Json =>
  item !== null && typeof item === 'object' && !Array.isArray(item) ? (item[key] ?? null) : null;
const first = <T>(items: T[]): T => {
  const [item] = items;
  if (item === undefined) throw new Error('home.json has none of these');
  return item;
};
const pick = (item: Entry, keys: string[]): Json =>
  Object.fromEntries(keys.map((key) => [key, item[key] ?? null]));
const without = (item: Json, key: string): Json => {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
  return Object.fromEntries(Object.entries(item).filter(([name]) => name !== key));
};
const entries = (model: Model, list: string, keep: (item: Entry) => boolean = () => true) =>
  ((model[list] ?? []) as Entry[]).filter(keep);

const WALL = ['levelId', 'start', 'end', 'thickness'];

const FIXED: [string, (model: Model) => [string, Json][]][] = [
  ['building.footprint', (model) => [['building.footprint', field(model.building, 'footprint')]]],
  [
    'building.roof, without its windows',
    (model) => [['building.roof', without(field(model.building, 'roof'), 'windows')]],
  ],
  [
    'building.roofThickness',
    (model) => [['building.roofThickness', field(model.building, 'roofThickness')]],
  ],
  [
    'walls[kind=exterior]: level, start, end, thickness, height',
    (model) =>
      entries(model, 'walls', (wall) => wall.kind === 'exterior').map((wall) => [
        `walls.${wall.id}`,
        pick(wall, [...WALL, 'height']),
      ]),
  ],
  [
    'walls[kind=interior]: level, start, end, thickness',
    (model) =>
      entries(model, 'walls', (wall) => wall.kind === 'interior').map((wall) => [
        `walls.${wall.id}`,
        pick(wall, WALL),
      ]),
  ],
  [
    'rooms: level and outline',
    (model) =>
      entries(model, 'rooms').map((room) => [
        `rooms.${room.id}`,
        pick(room, ['levelId', 'outline']),
      ]),
  ],
];

const values = (item: Json): Json => {
  if (Array.isArray(item)) return item.map(values);
  if (item === null || typeof item !== 'object') return item;
  if ('value' in item && 'source' in item) return values(field(item, 'value'));
  return Object.fromEntries(
    Object.keys(item)
      .sort()
      .map((key) => [key, values(field(item, key))]),
  );
};

const fixedHashes = (model: Model): Record<string, string> =>
  Object.fromEntries(
    FIXED.flatMap(([, read]) => read(model)).map(([path, item]) => [
      path,
      createHash('sha256')
        .update(JSON.stringify(values(item)))
        .digest('hex'),
    ]),
  );

const changed = (before: Model, after: Model) => {
  const a = fixedHashes(before);
  const b = fixedHashes(after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]);
};

const FIXED_RULE =
  'The exterior, floor plan and room plan are fixed: never move, resize or re-angle them. If a change seems needed, ask the owner in an issue; the owner approves a new fixed-geometry.json (CODEOWNERS).';

describe('the fixed geometry of data/homes/home.json', () => {
  it('is unchanged', async () => {
    await expect(
      `${JSON.stringify(fixedHashes(home()), null, 2)}\n`,
      FIXED_RULE,
    ).toMatchFileSnapshot('./fixed-geometry.json');
  });

  it('names the path of a moved outer wall, a resized room and a re-angled roof', () => {
    const model = home();
    const moved = structuredClone(model);
    const wall = first(entries(moved, 'walls', (item) => item.kind === 'exterior'));
    ((wall.start as Model).x as Model).value =
      (((wall.start as Model).x as Model).value as number) + 0.1;
    const room = first(entries(moved, 'rooms'));
    (first(room.outline as Model[]).x as Model).value = 99;
    ((moved.building as Model).roof as Model).pitch = 45;
    expect(changed(model, moved).sort()).toEqual(
      ['building.roof', `rooms.${room.id}`, `walls.${wall.id}`].sort(),
    );
  });

  it('a wall added or removed is a change too', () => {
    const model = home();
    const fewer = structuredClone(model);
    const gone = first((fewer.walls as Entry[]).splice(0, 1));
    expect(changed(model, fewer)).toEqual([`walls.${gone.id}`]);
  });

  it('leaves out what may still be refined: openings, stairs, ceilings, levels, finishes, notes', () => {
    const model = home();
    const refined = structuredClone(model);
    const opening = first(refined.openings as Entry[]);
    Object.assign(opening, { offset: 1.234, width: 0.9, sill: 0.8 });
    refined.stairs = [{ id: 'stair', width: 1 }];
    refined.ceilings = [{ id: 'ceiling', height: 2.2 }];
    first(refined.levels as Entry[]).elevation = -9;
    const building = refined.building as Model;
    building.finishes = {};
    building.northBearing = 0;
    (building.roof as Model).windows = [{ id: 'roof-window', width: 0.8 }];
    const wall = first(entries(refined, 'walls'));
    ((wall.start as Model).x as Model).note = 'refined from a photo';
    ((wall.start as Model).x as Model).source = 'measured';
    for (const room of entries(refined, 'rooms')) room.finishes = {};
    expect(changed(model, refined)).toEqual([]);
  });

  it('hashes values, not how keys are ordered', () => {
    const model = home();
    const reordered = structuredClone(model);
    const wall = first(entries(reordered, 'walls'));
    const { start, end, ...rest } = wall;
    (reordered.walls as Entry[])[0] = { ...rest, end, start } as Entry;
    expect(changed(model, reordered)).toEqual([]);
  });
});

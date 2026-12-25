import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel, ceilingHeightAt } from './home-model';

const model = HomeModel.parse(
  JSON.parse(
    readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8'),
  ) as unknown,
);
const at = (x: number, z: number) => ceilingHeightAt(model, 'souterrain', x, z);

describe('the ceilings of the real home', () => {
  it('hang at 2.15 in the rooms that were measured and stay at 2.35 in the others', () => {
    for (const [room, x, z] of [
      ['Bath room', 8, -8.5],
      ['Work room', 4.5, -8.5],
      ['Living room', 3, -3],
      ['Bed room', 11, -4],
      ['Kitchen', 11, -8.5],
      ['Corridor', 5, -6.6],
    ] as const)
      expect(at(x, z), room).toBe(2.15);
    expect(at(1.6, -8), 'Stair hall').toBe(2.35);
    expect(at(7.5, -4), 'Boiler room').toBe(2.35);
  });

  it('drop to 2.03 under the boxes along the outer walls, over the shower and along the Bath room’s east wall', () => {
    for (const [box, x, z] of [
      ['Bath room, north wall', 8, -10.3],
      ['Bath room, shower', 8.9, -8],
      ['Bath room, east wall', 9.2, -9.5],
      ['Work room, north wall', 4.5, -10.3],
      ['Kitchen, north wall', 11, -10.3],
      ['Kitchen, east wall', 12.8, -9],
      ['Corridor, east end', 12.8, -6.5],
      ['Bed room, east wall', 12.8, -4],
      ['Bed room, south wall', 11, -1.8],
      ['Living room, south wall', 3, -0.6],
      ['Living room, east wall', 5.8, -2],
    ] as const)
      expect(at(x, z), box).toBe(2.03);
  });

  it('end where the photos end them', () => {
    expect(at(5.8, -3), 'north of the Living room box on the east wall').toBe(2.15);
    expect(at(1.5, -0.6), "the Living room box's west end (31ca7d51)").toBe(2.03);
    expect(at(1.4, -0.6), 'the last metre of the south wall, up to the west wall').toBe(2.15);
    expect(at(8.85, -9.5), "0.42 out from the face of the Bath room's east wall").toBe(2.15);
    expect(at(8, -9.9), "0.30 out from the Bath room's north wall").toBe(2.15);
  });

  it('step twice in the Bed room: the box under a shallow upper step that reaches further', () => {
    expect(at(12.5, -4)).toBe(2.11);
    expect(at(11, -2.1)).toBe(2.11);
    expect(at(12.2, -4)).toBe(2.15);
  });

  it('keep every box 0.12 under its suspended ceiling', () => {
    const boxes = (model.ceilings ?? []).filter(
      (c) => c.id.endsWith('-box') && c.id !== 'souterrain-ceiling-corridor-box',
    );
    expect(boxes.map((c) => c.height.value)).toEqual([2.03, 2.03, 2.03, 2.03, 2.03, 2.03, 2.03]);
  });

  it('leave every outer opening its head: the windows end at the box, the patio door 0.08 under it', () => {
    const head = (id: string) => {
      const o = model.openings.find((x) => x.id === id);
      return o ? Math.round((o.sill.value + o.height.value) * 1000) / 1000 : undefined;
    };
    for (const id of [
      'window-souterrain-kitchen-north',
      'window-souterrain-bath-room-north',
      'window-souterrain-work-room-north',
      'window-souterrain-bed-room-east',
      'window-souterrain-living-room-south',
      'window-souterrain-living-room-south-east',
    ])
      expect(head(id), id).toBe(2.03);
    expect(head('door-souterrain-corridor-patio')).toBe(1.95);
  });
});

import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../piece-page/Inspector';
import { partBatches } from '../../scene/PartsMesh';
import { pieces } from '../registry';
import { wardrobeDoors } from './wardrobe';

function draw(id: string, overrides: Record<string, unknown> = {}) {
  const type = catalog.get(id);
  const piece = pieces.get(id);
  if (!type || !piece) throw new Error(`no type ${id}`);
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { parts: piece.parts(values, ctx), size, values };
}

const leaves = (overrides: Record<string, unknown>) =>
  draw('furniture.wardrobe', overrides).parts.filter((p) => p.role === 'leaf');

describe('the wardrobe', () => {
  it('has two doors with bar handles by default, as before it had a door count', () => {
    const { parts } = draw('furniture.wardrobe');
    expect(parts.filter((p) => p.role === 'leaf')).toHaveLength(2);
    expect(parts.filter((p) => p.role === 'handle')).toHaveLength(2);
    expect(parts.some((p) => p.material?.finish === 'glass.clear')).toBe(false);
  });

  it('draws the Bed room’s wall: five doors of 50 cm, a mirror door of 25 cm, one more door, no handles', () => {
    const overrides = {
      width: 3.25,
      doors: 7,
      mirrorDoor: 6,
      mirrorWidth: 0.25,
      handles: 'none',
    };
    const { values, parts } = draw('furniture.wardrobe', overrides);
    const doors = wardrobeDoors(values);
    expect(doors.map((d) => Number(d.width.toFixed(3)))).toEqual([
      0.5, 0.5, 0.5, 0.5, 0.5, 0.25, 0.5,
    ]);
    expect(doors.map((d) => d.mirror)).toEqual([false, false, false, false, false, true, false]);
    const edges = doors.map((d) => [d.center - d.width / 2, d.center + d.width / 2]);
    expect(edges.at(0)?.[0]).toBeCloseTo(-3.25 / 2);
    expect(edges.at(-1)?.[1]).toBeCloseTo(3.25 / 2);
    expect(parts.filter((p) => p.role === 'handle')).toEqual([]);
    const mirrors = leaves(overrides).filter((p) => p.material?.finish === 'glass.clear');
    expect(mirrors).toHaveLength(1);
    expect(mirrors.map((m) => m.center[0])).toEqual([doors.find((d) => d.mirror)?.center]);
  });

  it('ignores a mirror door beyond its doors, and keeps every door of a narrow wardrobe', () => {
    expect(leaves({ doors: 3, mirrorDoor: 5 }).map((p) => p.material?.finish)).not.toContain(
      'glass.clear',
    );
    const narrow = wardrobeDoors(
      draw('furniture.wardrobe', { width: 0.5, doors: 8, mirrorDoor: 1, mirrorWidth: 0.6 }).values,
    );
    expect(narrow).toHaveLength(8);
    for (const door of narrow) expect(door.width).toBeGreaterThan(0.04);
    expect(narrow.reduce((sum, d) => sum + d.width, 0)).toBeCloseTo(0.5);
  });
});

describe('the bed', () => {
  it('without a headboard nothing stands over the mattress but the pillows', () => {
    const tall = (overrides: Record<string, unknown>) =>
      draw('furniture.bed', overrides).parts.filter(
        (p) => p.role === 'body' && boundsOf([p]).max[1] > 0.6,
      );
    expect(tall({})).toHaveLength(1);
    expect(tall({ headboard: 'none' })).toEqual([]);
  });

  it('takes the colour of its sheet and of its pillows from a use, on a frame that keeps its own', () => {
    const made = { color: '#eeece6', mattressColor: '#22252d', pillowColor: '#a9b8b0' };
    const soft = draw('furniture.bed', made).parts.filter((p) => p.role === 'detail');
    expect(soft.map((p) => p.color)).toEqual(['#22252d', '#a9b8b0', '#a9b8b0', expect.any(String)]);
    expect(soft.at(-1)?.color).not.toBe('#eeece6');
    const frame = draw('furniture.bed', made).parts.filter((p) => p.role === 'body');
    expect(frame.every((p) => !['#22252d', '#a9b8b0'].includes(p.color))).toBe(true);
  });
});

describe('the chest of drawers', () => {
  it.each([1, 3, 6])('has a pane and a pull for each of its %i frosted drawers', (drawers) => {
    const { parts, size } = draw('furniture.chest-of-drawers', { drawers });
    expect(parts.filter((p) => p.role === 'glass')).toHaveLength(drawers);
    expect(parts.filter((p) => boundsOf([p]).max[2] > size.depth / 2 + 0.001)).toHaveLength(
      drawers,
    );
    expect(partBatches(parts)).toHaveLength(2);
  });

  it('solid fronts have no glass and are one mesh', () => {
    const { parts } = draw('furniture.chest-of-drawers', { fronts: 'solid' });
    expect(parts.filter((p) => p.role === 'glass')).toEqual([]);
    expect(partBatches(parts)).toHaveLength(1);
  });
});

describe('the armchair', () => {
  it('a wing chair’s back reaches its height and its seat cushion the seat height', () => {
    const { parts, size, values } = draw('furniture.armchair');
    expect(boundsOf(parts).max[1]).toBeCloseTo(size.height);
    const tops = parts.map((p) => boundsOf([p]).max[1]);
    expect(tops.some((y) => Math.abs(y - Number(values.seat)) < 1e-9)).toBe(true);
    expect(partBatches(parts)).toHaveLength(2);
  });

  it('a footstool is four legs and a cushion', () => {
    const { parts, size } = draw('furniture.armchair', {
      style: 'stool',
      width: 0.6,
      depth: 0.4,
      height: 0.44,
    });
    expect(parts).toHaveLength(5);
    expect(boundsOf(parts).max[1]).toBeCloseTo(size.height);
  });
});

describe('the floor lamp', () => {
  it.each(['dome', 'ring'])('with a %s head is one mesh as high as its height', (head) => {
    const { parts, size } = draw('furniture.floor-lamp', { head, height: 1.55 });
    expect(partBatches(parts)).toHaveLength(1);
    const { min, max } = boundsOf(parts);
    expect(max[1]).toBeCloseTo(1.55);
    expect(max[0] - min[0]).toBeCloseTo(size.width);
  });
});

describe('the desk lamp', () => {
  it('is one mesh as high as its height, its foot as wide as its diameter, its head forward by its reach', () => {
    const { parts, size } = draw('furniture.desk-lamp', { height: 0.51, reach: 0.19 });
    expect(parts).toHaveLength(3);
    expect(partBatches(parts)).toHaveLength(1);
    const { min, max } = boundsOf(parts);
    expect(max[1]).toBeCloseTo(0.51);
    expect(min[1]).toBeCloseTo(0);
    expect(max[0] - min[0]).toBeCloseTo(size.width);
    expect(max[2]).toBeGreaterThan(0.19);
    expect(max[2]).toBeLessThan(0.19 + 0.03);
  });
});

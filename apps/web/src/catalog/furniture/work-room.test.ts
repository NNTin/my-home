import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { partItems, IDENTITY } from '../../builder/drawList';
import { pieces } from '../registry';
import type { Part } from '../types';
import { insertOfRow } from './work-room';

function build(id: string, overrides: Record<string, unknown> = {}) {
  const type = catalog.get(id)!;
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  const piece = pieces.get(id)!;
  return { parts: piece.parts(values, ctx), emitters: piece.emits?.(values, ctx) ?? [] };
}

const glowing = (parts: Part[]) => parts.filter((p) => p.material?.glow !== undefined);
const xs = (parts: Part[]) =>
  parts.map((p) => Math.round(p.center[0] * 1e6) / 1e6 + 0).sort((a, b) => a - b);

describe('the cube towers', () => {
  it('fill the rows from the top: glass, then drawers, then doors, then open', () => {
    const inserts = { glass: 2, drawers: 1, doors: 1 };
    expect([0, 1, 2, 3, 4].map((row) => insertOfRow(row, inserts))).toEqual([
      'glass',
      'glass',
      'drawers',
      'doors',
      'open',
    ]);
  });

  it('share one frame: the open tower is the tower with inserts without its inserts', () => {
    const doors = build('furniture.cube-tower-doors').parts;
    const open = build('furniture.cube-tower-open').parts;
    const none = build('furniture.cube-tower-doors', {
      glassRows: 0,
      drawerRows: 0,
      doorRows: 0,
    }).parts;
    expect(none).toEqual(open);
    expect(open.filter((p) => p.role === 'leaf' || p.role === 'glass')).toHaveLength(0);
    expect(doors.filter((p) => p.role === 'glass')).toHaveLength(8);
    expect(doors.filter((p) => p.role === 'leaf')).toHaveLength(6);
    expect(doors.filter((p) => p.role === 'handle')).toHaveLength(10);
  });
});

describe('the RGB strips', () => {
  it('draw the hutch strip and its light in the placement colour', () => {
    const { parts, emitters } = build('furniture.hutch', { lightColor: '#06f6ad' });
    const [strip] = glowing(parts);
    expect(glowing(parts)).toHaveLength(1);
    expect(strip!.color).toBe('#06f6ad');
    expect(emitters.map((e) => e.color)).toEqual(['#06f6ad']);
    const [item] = partItems([strip!], 'hutch', { kind: 'placement', id: 'hutch' }, IDENTITY);
    expect(item!.material).toMatchObject({ emissive: '#06f6ad' });
  });

  it('puts the cabinet strip along the back, under it, or nowhere', () => {
    const back = build('furniture.printer-cabinet', { lightColor: '#ff00aa' });
    const under = build('furniture.printer-cabinet', { strip: 'under' });
    const none = build('furniture.printer-cabinet', { strip: 'none' });
    const [b] = glowing(back.parts);
    const [u] = glowing(under.parts);
    expect(b!.color).toBe('#ff00aa');
    expect(b!.center[2]).toBeLessThan(-0.15);
    expect(u!.center[1]).toBeLessThan(0.09);
    expect(back.emitters).toHaveLength(1);
    expect(back.emitters[0]!.color).toBe('#ff00aa');
    expect(glowing(none.parts)).toHaveLength(0);
    expect(none.emitters).toHaveLength(0);
  });

  it('mirrors the cabinet for open compartments on the left', () => {
    const right = build('furniture.printer-cabinet').parts;
    const left = build('furniture.printer-cabinet', { openSide: 'left' }).parts;
    expect(xs(left)).toEqual(
      xs(right.map((p) => ({ ...p, center: [-p.center[0], p.center[1], p.center[2]] }))),
    );
  });
});

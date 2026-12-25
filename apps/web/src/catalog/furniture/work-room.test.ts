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

function one(parts: Part[], role: Part['role']): Part {
  const part = parts.find((p) => p.role === role);
  if (!part) throw new Error(`no ${role} part`);
  return part;
}

const wide = (part: Part) => part.size[part.rotationY ? 2 : 0];
const box = (part: Part) => ({
  left: part.center[0] - wide(part) / 2,
  right: part.center[0] + wide(part) / 2,
  bottom: part.center[1] - part.size[1] / 2,
  top: part.center[1] + part.size[1] / 2,
});

describe('the display cabinet beside an open column', () => {
  const { parts, emitters } = build('furniture.display-cabinet', {
    layout: 'glazed-open',
    width: 1.2,
    height: 2,
  });
  const leaves = parts.filter((p) => p.role === 'leaf' && p.color !== '#282725').map(box);
  const glass = parts.filter((p) => p.role === 'glass').map(box);

  it('has two glass doors over a wide drawer over two doors on the left two thirds', () => {
    expect(glass).toHaveLength(2);
    for (const pane of glass) {
      expect(pane.right).toBeLessThan(0.2);
      expect(pane.bottom).toBeGreaterThan(0.79);
    }
    const left = leaves.filter((leaf) => leaf.right < 0.2 + 1e-6);
    expect(left.map((leaf) => Math.round((leaf.right - leaf.left) * 100) / 100).sort()).toEqual([
      0.4, 0.4, 0.8,
    ]);
    expect(Math.max(...left.map((leaf) => leaf.top))).toBeCloseTo(0.79, 2);
  });

  it('leaves the right third open over three drawers', () => {
    const column = leaves.filter((leaf) => leaf.left > 0.2 - 1e-6);
    expect(column).toHaveLength(3);
    expect(Math.max(...column.map((leaf) => leaf.top))).toBeCloseTo(0.61, 2);
    expect(Math.min(...column.map((leaf) => leaf.bottom))).toBeCloseTo(0.07, 2);
    expect(parts.filter((p) => p.role === 'handle')).toHaveLength(6);
  });

  it('lights the glazed part only', () => {
    expect(glowing(parts).every((strip) => box(strip).right < 0.2)).toBe(true);
    expect(emitters.map((e) => Math.sign(e.position[0]))).toEqual([-1]);
  });
});

describe('the screen', () => {
  const panelOf = (parts: Part[]) => box(one(parts, 'body'));

  it('is 16:9 at the top of its height, on a stand, on two feet or on a bracket', () => {
    const stand = build('furniture.screen', { width: 0.61, height: 0.5 }).parts;
    const panel = panelOf(stand);
    expect(panel.top).toBeCloseTo(0.5);
    expect(panel.right - panel.left).toBeCloseTo(0.61);
    expect(panel.top - panel.bottom).toBeCloseTo((0.61 * 9) / 16 + 0.016);
    expect(stand.filter((p) => p.role === 'detail')).toHaveLength(2);

    const feet = build('furniture.screen', { width: 1.4, height: 0.86, support: 'feet' }).parts;
    expect(xs(feet.filter((p) => p.role === 'detail'))).toEqual([-0.504, -0.504, 0.504, 0.504]);
    expect(panelOf(feet).top).toBeCloseTo(0.86);
  });

  it('fills its height on a bracket, with the panel at the front', () => {
    const { parts } = build('furniture.screen', { height: 0.4, depth: 0.2, support: 'bracket' });
    const panel = one(parts, 'body');
    expect(panelOf(parts)).toMatchObject({ bottom: 0, top: 0.4 });
    expect(panel.center[2]).toBeGreaterThan(0.07);
    expect(one(parts, 'glass').center[2]).toBeCloseTo(0.0995);
  });
});

describe('the PC tower and the 3D printer', () => {
  it('puts the glass on the side asked for, or leaves it out', () => {
    const side = (glassSide: string) =>
      build('furniture.pc-tower', { glassSide })
        .parts.filter((p) => p.role === 'glass')
        .map((p) => Math.sign(p.center[0]));
    expect(side('left')).toEqual([-1]);
    expect(side('right')).toEqual([1]);
    expect(side('none')).toEqual([]);
  });

  it('hangs two spools on the side asked for, or none', () => {
    const spools = (side: string) =>
      build('furniture.printer-3d', { spools: side })
        .parts.filter((p) => p.shape === 'cylinder')
        .map((p) => Math.sign(p.center[0]));
    expect(spools('right')).toEqual([1, 1]);
    expect(spools('left')).toEqual([-1, -1]);
    expect(spools('none')).toEqual([]);
  });
});

describe('the monitor riser', () => {
  it('is a board at its height on two frames that stand on what carries it', () => {
    const { parts } = build('furniture.monitor-riser', { width: 0.7, depth: 0.24, height: 0.09 });
    const board = box(one(parts, 'board'));
    expect(board).toMatchObject({ left: -0.35, right: 0.35 });
    expect(board.top).toBeCloseTo(0.09);
    const frames = parts.filter((p) => p.role === 'detail').map(box);
    expect(frames).toHaveLength(6);
    expect(Math.min(...frames.map((f) => f.bottom))).toBeCloseTo(0);
    expect(Math.max(...frames.map((f) => f.top))).toBeCloseTo(board.bottom);
    expect(Math.min(...frames.map((f) => f.left))).toBeGreaterThan(board.left);
    expect(Math.max(...frames.map((f) => f.right))).toBeLessThan(board.right);
  });
});

describe('the desk’s privacy panel', () => {
  const panel = (overrides: Record<string, unknown>) =>
    build('furniture.desk', { base: 'sit-stand', width: 1.2, ...overrides }).parts.filter(
      (p) => p.role === 'board' && p.center[1] > 0.8,
    );

  it('is a white frame around a grey face, at the right end of the back edge', () => {
    const [frame, face] = panel({ screenWidth: 0.7 });
    if (!frame || !face) throw new Error('no panel');
    expect(box(frame).left).toBeCloseTo(-0.155);
    expect(box(frame).right).toBeCloseTo(0.545);
    expect(face.color).not.toBe(frame.color);
    expect(box(face).left).toBeGreaterThan(box(frame).left);
    expect(box(face).top).toBeLessThan(box(frame).top);
    expect(face.size[2]).toBeGreaterThan(frame.size[2]);
    expect(panel({})).toHaveLength(0);
  });
});

import { act, renderHook } from '@testing-library/react';
import { HomeModel, HomeSeed, LevelId, typeId } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { isEditMode, setEditMode } from '../editMode/editMode';
import { furniture } from '../catalog/furniture';
import { createContext, moveItem } from '../editor/operations';
import type { EditorItem } from '../editor/item';
import { FrameGovernor } from '../quality/governor';
import { setPerfShown } from '../quality/perfSwitch';
import { viewerRenders } from '../quality/renderCount';
import { editorItem, mockHome, seedItem } from '../test/fixtures';
import { createDragProfile, noDragProfile, type DragProfile } from './dragProfile';
import {
  DRAG_REACH,
  dragItemOf,
  useDragMotion,
  useDragProbe,
  useDragProfile,
  type DragProbeSource,
} from './useDragProbe';

const ctx = createContext(mockHome, furniture);
const rug = editorItem({ id: 'a-rug', typeId: typeId('furniture.rug') });
const shelf = editorItem({ id: 'b-shelf', mounting: 'wall' });
const bed = editorItem({ id: 'c-bed', position: { x: -3, z: 2.5 } });
const chair = editorItem({ id: 'd-chair', typeId: typeId('furniture.chair') });

const probe = (profile: DragProfile, items: EditorItem[] = [chair, bed, rug, shelf]) => {
  const handlers = { onSelect: vi.fn(), onMoveStart: vi.fn(), onMove: vi.fn() };
  const cancel = vi.fn();
  const source = (revision: number): DragProbeSource => ({
    ctx,
    items,
    revision,
    handlers,
    cancel,
  });
  const hook = renderHook(({ revision }) => useDragProbe(profile, source(revision)), {
    initialProps: { revision: 0 },
  });
  return { ...hook, handlers, cancel };
};

afterEach(() => {
  setPerfShown(false);
  setEditMode(false);
});

describe('the drag probe of the perf check', () => {
  it('counts each render of the viewer that calls it, in or out of perf mode', () => {
    const before = viewerRenders();
    const { rerender } = probe(noDragProfile);
    expect(viewerRenders()).toBe(before + 1);
    rerender({ revision: 0 });
    rerender({ revision: 1 });
    expect(viewerRenders()).toBe(before + 3);
    const governor = new FrameGovernor();
    expect(governor.perf().viewerRenders).toBe(before + 3);
    governor.dispose();
  });

  it('drags the first floor item that blocks the walk, by id', () => {
    expect(dragItemOf(ctx, [chair, bed, rug, shelf])?.id).toBe('c-bed');
    expect(dragItemOf(ctx, [rug, shelf])).toBeUndefined();
  });

  it('passes over a floor item that cannot move, and takes it when none can', () => {
    const stuck = editorItem({ id: 'a-stuck', levelId: LevelId.parse('no-such-level') });
    expect(dragItemOf(ctx, [chair, bed, stuck, rug, shelf])?.id).toBe('c-bed');
    expect(dragItemOf(ctx, [stuck, rug, shelf])?.id).toBe('a-stuck');
  });

  it('finds an item in the real home that the perf check\u2019s path moves by more than 5 cm', () => {
    const real = createContext(HomeModel.parse(structuredClone(realHomeJson)), furniture);
    const items = HomeSeed.parse(realSeedJson).placements.map(seedItem);
    const item = dragItemOf(real, items);
    if (!item) throw new Error('no item to drag');
    const { x, z } = item.position;
    const farthest = Math.max(
      ...Array.from({ length: 60 }, (_, k) => {
        const along = DRAG_REACH * Math.sin((2 * Math.PI * (k + 1)) / 60);
        const moved = moveItem(real, items, item, [x + along, z + along]);
        return moved.ok ? Math.hypot(moved.item.position.x - x, moved.item.position.z - z) : 0;
      }),
    );
    expect(farthest).toBeGreaterThan(0.05);
  });

  it('exists only in perf mode, so an ordinary session neither records nor exposes it', () => {
    const { result } = renderHook(() => useDragProfile());
    expect(result.current).toBe(noDragProfile);
    probe(result.current);
    expect(window.__myHomeDrag).toBeUndefined();
  });

  it('switches the profile on with ?perf=1', () => {
    setPerfShown(true);
    const { result } = renderHook(() => useDragProfile());
    expect(result.current.on).toBe(true);
  });

  it('drives the real handlers by offsets from the start, counting drags and commits', () => {
    const profile = createDragProfile();
    const governor = { setMoving: vi.fn() };
    const motion = renderHook(() => useDragMotion(governor));
    const { handlers, cancel, rerender, unmount } = probe(profile);
    const drag = window.__myHomeDrag;
    if (!drag) throw new Error('no drag probe');
    expect(drag.begin()).toBe('c-bed');
    expect(isEditMode()).toBe(true);
    expect(handlers.onMoveStart).toHaveBeenCalledWith('c-bed');
    expect(governor.setMoving).toHaveBeenLastCalledWith('drag', true);
    drag.move([0.1, 0]);
    drag.move([0.2, -0.05]);
    rerender({ revision: 1 });
    rerender({ revision: 2 });
    expect(handlers.onMove.mock.calls).toEqual([
      ['c-bed', [-2.9, 2.5]],
      ['c-bed', [-2.8, 2.45]],
    ]);
    const report = drag.report();
    expect(report.drags).toBe(2);
    expect(report.commits).toBe(2);
    expect(report.collision).toHaveLength(2);
    expect(drag.where('c-bed')).toEqual([-3, 2.5]);
    act(() => drag.cancel());
    expect(cancel).toHaveBeenCalledOnce();
    expect(governor.setMoving).toHaveBeenLastCalledWith('drag', false);
    motion.unmount();
    expect(isEditMode()).toBe(false);
    drag.move([1, 1]);
    expect(handlers.onMove).toHaveBeenCalledTimes(2);
    unmount();
    expect(window.__myHomeDrag).toBeUndefined();
  });

  it('selects the item it drags, out of edit mode, for the check of a first selection', () => {
    setPerfShown(true);
    const { result } = renderHook(() => useDragProfile());
    const { handlers } = probe(result.current);
    expect(window.__myHomeDrag?.select()).toBe('c-bed');
    expect(handlers.onSelect).toHaveBeenCalledWith('c-bed');
    expect(handlers.onMoveStart).not.toHaveBeenCalled();
    expect(isEditMode()).toBe(false);
    probe(result.current, [rug, shelf]);
    expect(window.__myHomeDrag?.select()).toBeUndefined();
  });
});

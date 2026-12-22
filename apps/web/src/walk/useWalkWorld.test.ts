import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { editorItem, mockHome } from '../test/fixtures';
import { createDragProfile, noDragProfile, type DragProfile } from './dragProfile';
import { furnitureBlockers, useWalkWorld } from './useWalkWorld';
import { buildWalkWorld } from './world';

const scene = buildHome(mockHome);
const ctx = createContext(mockHome, furniture);
const bed = editorItem();
const moved = editorItem({ position: { x: -3.2, z: 2.5 } });

const plain = (world: ReturnType<typeof buildWalkWorld>) => ({
  blockers: world.blockers,
  surfaces: world.surfaces.map(({ heightAt, ...surface }) => ({
    ...surface,
    height: heightAt(surface.outline[0] ?? [0, 0]),
  })),
});

const render = (profile: DragProfile, items = [bed]) =>
  renderHook(({ items }) => useWalkWorld(mockHome, scene, ctx, items, profile), {
    initialProps: { items },
  });

describe('the walking world of the viewer', () => {
  it('is the same world with the drag profile on or off', () => {
    const off = render(noDragProfile).result.current;
    const on = render(createDragProfile()).result.current;
    const direct = buildWalkWorld(mockHome, scene, furnitureBlockers(scene, ctx, [bed]));
    expect(plain(on)).toEqual(plain(direct));
    expect(plain(off)).toEqual(plain(direct));
    expect(furnitureBlockers(scene, ctx, [bed])).toHaveLength(1);
  });

  it('counts one rebuild per changed furniture list, timing its static and dynamic parts', () => {
    const profile = createDragProfile();
    const { rerender } = render(profile);
    const after = [moved];
    rerender({ items: after });
    rerender({ items: after });
    const report = profile.report();
    expect(report.rebuilds).toBe(2);
    expect(report.static).toHaveLength(2);
    expect(report.dynamic).toHaveLength(2);
    expect(report.collision).toHaveLength(0);
  });
});

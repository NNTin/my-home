import type { LiveEntity } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { render, screen } from '@testing-library/react';
import { ConeGeometry, Mesh, RingGeometry, type Material } from 'three';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLiveMessage } from '../live-feed/feed';
import {
  levelShown,
  LiveMarkers,
  LiveRoster,
  markerBody,
  markerStyle,
  rosterText,
} from './live-layer';

const view = {
  levels: [
    { id: 'souterrain', index: 0 },
    { id: 'ground', index: 1 },
  ],
  maxLevelIndex: 1,
  hiddenLevels: [],
};

const entity = (entityId: string, extra: Partial<LiveEntity['pose']> = {}): LiveEntity => ({
  entityId,
  category: 'person',
  source: 'walk',
  pose: { position: { x: 1, y: 0, z: 2 }, levelId: 'ground', ...extra },
  updatedAt: '2026-12-09T10:00:00.000Z',
});

afterEach(() => {
  act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
});

type Node = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>['scene']['children'][number];
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const cones = (node: Node) =>
  all(node).filter(
    ({ instance }) => instance instanceof Mesh && instance.geometry instanceof ConeGeometry,
  );

describe('the live markers', () => {
  it('draws a marker per remote entity, with a facing cone only when the yaw is known', async () => {
    applyLiveMessage({
      type: 'snapshot',
      entities: [entity('facing-0001', { yaw: 1 }), entity('blind-00001')],
    });
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    const [layer] = renderer.scene.children;
    if (!layer) throw new Error('no layer');
    const [facing, blind] = layer.children;
    if (!facing || !blind) throw new Error('expected two markers');
    expect(cones(facing)).toHaveLength(1);
    expect(cones(blind)).toHaveLength(0);
    await renderer.advanceFrames(1, 16);
    expect(facing.instance.position.toArray()).toEqual([1, 0, 2]);
    expect(facing.instance.rotation.y).toBe(1);
    await renderer.unmount();
  });

  it('draws nothing for a marker on a level cut away: hidden at once, without asking for a frame', async () => {
    applyLiveMessage({
      type: 'snapshot',
      entities: [entity('upstairs-01', { yaw: 0, levelId: 'ground' })],
    });
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={{ ...view, maxLevelIndex: 0 }} />,
    );
    const [layer] = renderer.scene.children;
    const [marker] = layer?.children ?? [];
    if (!marker) throw new Error('expected a marker');
    expect(marker.instance.visible).toBe(false);
    expect(marker.instance.position.toArray()).toEqual([1, 0, 2]);
    await renderer.unmount();
  });

  it("gives every marker the layer's materials, tinted per marker, and keeps them while markers come and go", async () => {
    act(() =>
      applyLiveMessage({
        type: 'snapshot',
        entities: [entity('first-00001', { yaw: 0 }), entity('second-0001', { yaw: 0 })],
      }),
    );
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    const markers = () => renderer.scene.children[0]?.children ?? [];
    const meshes = () =>
      markers()
        .flatMap(all)
        .map(({ instance }) => instance)
        .filter((instance): instance is Mesh => instance instanceof Mesh);
    const shared = new Set(meshes().map(({ material }) => material as Material));
    expect(shared.size).toBe(3);
    const tints = markers().map((marker) => {
      const ring = all(marker).find(({ instance }) => instance instanceof Mesh)?.instance as Mesh;
      const colour = ring.geometry.getAttribute('color');
      return [colour.getX(0), colour.getY(0), colour.getZ(0)];
    });
    expect(tints[0]).not.toEqual(tints[1]);
    const disposed: Material[] = [];
    for (const material of shared)
      material.addEventListener('dispose', () => disposed.push(material));
    for (const entities of [
      [entity('first-00001', { yaw: 0 })],
      [entity('first-00001', { yaw: 0 }), entity('third-00001', { yaw: 0 })],
    ]) {
      act(() => applyLiveMessage({ type: 'snapshot', entities }));
      await renderer.advanceFrames(1, 16);
    }
    expect(new Set(meshes().map(({ material }) => material))).toEqual(shared);
    expect(disposed).toEqual([]);
    await renderer.unmount();
    expect(new Set(disposed)).toEqual(shared);
  });

  it('draws a physical source with a second ring and a limited one pale, with the same three materials', async () => {
    const walker = entity('walker-0001', { yaw: 0 });
    const phone = (state: 'tracking' | 'limited'): LiveEntity => ({
      ...entity('phone-00001', { yaw: 0 }),
      source: 'android-tracking',
      quality: { state },
    });
    act(() => applyLiveMessage({ type: 'snapshot', entities: [walker, phone('tracking')] }));
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    const markers = () => renderer.scene.children[0]?.children ?? [];
    const meshes = (nodes: Node[]) =>
      nodes
        .flatMap(all)
        .map(({ instance }) => instance)
        .filter((instance): instance is Mesh => instance instanceof Mesh);
    const rings = (index: number) =>
      meshes(markers().slice(index, index + 1)).filter(
        ({ geometry }) => geometry instanceof RingGeometry,
      );
    expect(rings(0)).toHaveLength(1);
    expect(rings(1)).toHaveLength(2);
    const shared = new Set(meshes(markers()).map(({ material }) => material));
    expect(shared.size).toBe(3);
    const tintOf = (mesh: Mesh | undefined) => {
      const colour = mesh?.geometry.getAttribute('color');
      return colour ? [colour.getX(0), colour.getY(0), colour.getZ(0)] : [];
    };
    const clear = meshes(markers().slice(1)).map(tintOf);
    act(() => applyLiveMessage({ type: 'snapshot', entities: [walker, phone('limited')] }));
    await renderer.advanceFrames(1, 16);
    const pale = meshes(markers().slice(1)).map(tintOf);
    expect(pale).toHaveLength(clear.length);
    pale.forEach((tint, index) => {
      expect(tint).not.toEqual(clear[index]);
      expect(Math.min(...tint)).toBeGreaterThan(Math.min(...(clear[index] ?? [])));
    });
    expect(new Set(meshes(markers()).map(({ material }) => material))).toEqual(shared);
    await renderer.unmount();
  });

  it('falls back to a generic body for a category without its own', () => {
    expect(markerBody('person')).not.toBe(markerBody('pet'));
    expect(markerBody('pet')).toBe(markerBody('robot'));
  });

  it('hides a marker on a level the observer cut away or hid', () => {
    expect(levelShown('ground', view)).toBe(true);
    expect(levelShown('ground', { ...view, maxLevelIndex: 0 })).toBe(false);
    expect(levelShown('ground', { ...view, hiddenLevels: ['ground'] })).toBe(false);
    expect(levelShown(undefined, { ...view, maxLevelIndex: 0 })).toBe(true);
    expect(levelShown('garden', view)).toBe(true);
  });

  it('knows a tracked entity and a limited one by quality alone', () => {
    expect(markerStyle(undefined)).toEqual({ tracked: false, limited: false });
    expect(markerStyle({ state: 'tracking', confidence: 0.6 })).toEqual({
      tracked: true,
      limited: false,
    });
    expect(markerStyle({ state: 'limited' })).toEqual({ tracked: true, limited: true });
    expect(rosterText({ category: 'person', quality: undefined })).toBe('Someone is walking here');
    expect(rosterText({ category: 'person', quality: { state: 'tracking' } })).toBe(
      'Someone is here',
    );
    expect(rosterText({ category: 'person', quality: { state: 'limited' } })).toBe(
      'Someone is here, position uncertain',
    );
    expect(rosterText({ category: 'robot', quality: { state: 'tracking' } })).toBe(
      'Something is moving here',
    );
  });

  it('says in the list how well a tracked entity is known', () => {
    applyLiveMessage({
      type: 'snapshot',
      entities: [
        entity('walker-0001'),
        { ...entity('phone-00001'), source: 'android-tracking', quality: { state: 'limited' } },
      ],
    });
    render(<LiveRoster />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.dataset.quality)).toEqual(['', 'limited']);
    expect(items[1]).toHaveTextContent('Someone is here, position uncertain');
  });

  it('draws and lists nothing while nobody shares', async () => {
    act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    expect(renderer.scene.children[0]?.children ?? []).toHaveLength(0);
    await renderer.unmount();
    render(<LiveRoster />);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('follows its entity onto another level, and hides it where that level is cut away', async () => {
    const climber = (levelId: string, y: number) =>
      entity('climber-001', { levelId, position: { x: 1, y, z: 2 } });
    act(() => applyLiveMessage({ type: 'snapshot', entities: [climber('souterrain', -2.6)] }));
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={{ ...view, maxLevelIndex: 0 }} />,
    );
    const marker = () => renderer.scene.children[0]?.children[0];
    await renderer.advanceFrames(2, 16);
    expect(marker()?.instance.visible).toBe(true);
    act(() => applyLiveMessage({ type: 'pose', entity: climber('ground', 0) }));
    await renderer.advanceFrames(2, 16);
    expect(marker()?.instance.visible).toBe(false);
    expect(marker()?.instance.position.y).toBe(0);
    await renderer.unmount();
  });

  it('lists the remote entities for assistive technology, without who they are', () => {
    act(() =>
      applyLiveMessage({ type: 'snapshot', entities: [entity('walker-0001', { yaw: 0 })] }),
    );
    render(<LiveRoster />);
    const item = screen.getByText('Someone is walking here');
    expect(item.dataset.entity).toBe('walker-0001');
    expect(screen.getByRole('list', { name: 'People sharing their position' })).toBeTruthy();
  });
});

import type { LiveEntity } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { render, screen } from '@testing-library/react';
import {
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  Group,
  Mesh,
  RingGeometry,
  type Material,
} from 'three';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { actorStore } from '../actors/store';
import { applyLiveMessage } from '../live-feed/feed';
import {
  levelShown,
  LiveMarkers,
  LiveRoster,
  MapLive,
  markerStyle,
  rosterText,
} from './live-layer';
import { markerBody, placePhone } from './figures';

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

  it('draws a physical source with a second ring and a limited one pale, with the same four materials', async () => {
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
    expect(shared.size).toBe(4);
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

  it('gives the phone holder, the walker, another person and a thing each their own body', () => {
    const bodies = [
      markerBody({ category: 'person', source: 'android-tracking' }),
      markerBody({ category: 'person', source: 'walk' }),
      markerBody({ category: 'person', source: 'synthetic' }),
      markerBody({ category: 'pet', source: 'walk' }),
    ];
    expect(new Set(bodies).size).toBe(4);
    expect(markerBody({ category: 'robot', source: 'android-tracking' })).toBe(bodies[3]);
  });

  it('draws a phone with a view beam for the phone holder and footprints for the walker', async () => {
    const phone: LiveEntity = { ...entity('phone-00001', { yaw: 0 }), source: 'android-tracking' };
    const blind: LiveEntity = { ...entity('blind-00001'), source: 'android-tracking' };
    act(() =>
      applyLiveMessage({
        type: 'snapshot',
        entities: [phone, entity('walker-0001', { yaw: 0 }), blind],
      }),
    );
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    const count = (index: number, kind: typeof BoxGeometry | typeof CircleGeometry) =>
      all(renderer.scene.children[0]?.children[index] as Node).filter(
        ({ instance }) => instance instanceof Mesh && instance.geometry instanceof kind,
      ).length;
    expect([count(0, BoxGeometry), count(0, CircleGeometry)]).toEqual([1, 0]);
    expect([count(1, BoxGeometry), count(1, CircleGeometry)]).toEqual([0, 2]);
    expect(cones(renderer.scene.children[0]?.children[0] as Node)).toHaveLength(1);
    expect(cones(renderer.scene.children[0]?.children[2] as Node)).toHaveLength(0);
    await renderer.unmount();
  });

  it('holds the phone at the published height, pitch and roll, and at chest height without them', async () => {
    const node = new Group();
    placePhone(node, { height: 0.9, pitch: -0.5, roll: 0.3 });
    expect(node.position.toArray()).toEqual([0, 0.9, 0]);
    expect([node.rotation.x, node.rotation.y, node.rotation.z, node.rotation.order]).toEqual([
      -0.5,
      0,
      0.3,
      'YXZ',
    ]);
    const held = (device?: LiveEntity['pose']['device']): LiveEntity => ({
      ...entity('phone-00001', { yaw: 0, ...(device && { device }) }),
      source: 'android-tracking',
    });
    act(() => applyLiveMessage({ type: 'snapshot', entities: [held()] }));
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId="home" levels={view.levels} visibility={view} />,
    );
    const phone = () =>
      all(renderer.scene.children[0]?.children[0] as Node).find(
        ({ instance }) => instance instanceof Mesh && instance.geometry instanceof BoxGeometry,
      )?.instance.parent;
    await renderer.advanceFrames(1, 16);
    expect(phone()?.position.y).toBe(1.35);
    act(() =>
      applyLiveMessage({ type: 'pose', entity: held({ height: 0.6, pitch: -1, roll: 0.2 }) }),
    );
    await renderer.advanceFrames(40, 16);
    expect(phone()?.position.y).toBeCloseTo(0.6);
    expect(phone()?.rotation.x).toBeCloseTo(-1);
    expect(phone()?.rotation.z).toBeCloseTo(0.2);
    await renderer.unmount();
  });

  it('marks each kind on the map with its own icon, the tracked one ringed and the limited one pale', () => {
    act(() =>
      applyLiveMessage({
        type: 'snapshot',
        entities: [
          {
            ...entity('phone-00001', { yaw: 0 }),
            source: 'android-tracking',
            quality: { state: 'limited' },
          },
          entity('walker-0001', { yaw: 0 }),
          { ...entity('robot-00001'), category: 'robot' },
          entity('upstairs-01', { levelId: 'souterrain' }),
        ],
      }),
    );
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.1} />
      </svg>,
    );
    const marks = [...container.querySelectorAll<SVGGElement>('.map-live')];
    expect(marks.map((mark) => mark.dataset.figure)).toEqual(['phone-holder', 'walker', 'thing']);
    expect(marks.map((mark) => mark.querySelectorAll('rect, ellipse').length)).toEqual([1, 2, 0]);
    expect(marks.map((mark) => mark.querySelectorAll('circle').length)).toEqual([1, 0, 1]);
    expect(marks.map((mark) => mark.querySelectorAll('path').length)).toEqual([1, 1, 0]);
    expect(marks.map((mark) => mark.getAttribute('opacity'))).toEqual(['0.4', '1', '1']);
  });

  it('hides a marker on a level the observer cut away or hid', () => {
    expect(levelShown('ground', view)).toBe(true);
    expect(levelShown('ground', { ...view, maxLevelIndex: 0 })).toBe(false);
    expect(levelShown('ground', { ...view, hiddenLevels: ['ground'] })).toBe(false);
    expect(levelShown(undefined, { ...view, maxLevelIndex: 0 })).toBe(true);
    expect(levelShown('garden', view)).toBe(true);
  });

  it('knows a tracked entity, a limited one and a last known place by quality alone', () => {
    expect(markerStyle(undefined)).toEqual({ tracked: false, limited: false, resting: false });
    expect(markerStyle({ state: 'tracking', confidence: 0.6 })).toEqual({
      tracked: true,
      limited: false,
      resting: false,
    });
    expect(markerStyle({ state: 'limited' })).toEqual({
      tracked: true,
      limited: true,
      resting: false,
    });
    expect(markerStyle({ state: 'last-known', confidence: 0.6 })).toEqual({
      tracked: false,
      limited: true,
      resting: true,
    });
    const seen = '2026-12-09T10:00:00.000Z';
    const now = Date.parse(seen) + 5 * 60_000;
    const text = (
      category: 'person' | 'robot' | 'pet',
      quality?: { state: 'tracking' | 'limited' | 'last-known' },
    ) => rosterText({ category, quality, updatedAt: seen }, now);
    expect(text('person')).toBe('Someone is walking here');
    expect(text('person', { state: 'tracking' })).toBe('Someone is here');
    expect(text('person', { state: 'limited' })).toBe('Someone is here, position uncertain');
    expect(text('robot', { state: 'tracking' })).toBe('Something is moving here');
    expect(text('pet', { state: 'tracking' })).toBe('Something is moving here');
    expect(text('pet', { state: 'last-known' })).toBe('Last seen here 5 min ago');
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

  it('lists a pet at its last known place with its age, and marks it on the map with that age', () => {
    const resting = {
      ...entity('pet-00000001'),
      category: 'pet' as const,
      source: 'camera-track' as const,
      quality: { state: 'last-known' as const },
    };
    applyLiveMessage({ type: 'snapshot', entities: [entity('walker-0001'), resting] });
    render(<LiveRoster />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.dataset.quality)).toEqual(['', 'last-known']);
    expect(items[1]?.textContent).toMatch(/^Last seen here \d+ (min|h|days?) ago$/);
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.05} />
      </svg>,
    );
    const marks = [...container.querySelectorAll('.map-live')];
    expect(marks.map((mark) => mark.querySelector('[data-age]')?.textContent ?? null)).toEqual([
      null,
      expect.stringMatching(/ ago$/),
    ]);
    expect(marks[1]?.getAttribute('opacity')).toBe('0.4');
    expect(marks[1]?.querySelector('circle[fill="none"]')).toBeNull();
  });

  it('calls a cat the home knows by its name, live and at its last known place, and no other', () => {
    const pet = (entityId: string, extra: Partial<LiveEntity>): LiveEntity => ({
      ...entity(entityId),
      category: 'pet',
      source: 'camera-track',
      ...extra,
    });
    const rest = { levelId: 'ground', x: 0, z: 0, yaw: 0, state: 'sit' as const };
    act(() => {
      actorStore.setActors([{ id: 'chili', name: 'Chili', model: 'cat.chili', rest }]);
      applyLiveMessage({
        type: 'snapshot',
        entities: [
          pet('pet-00000001', { actorId: 'chili', quality: { state: 'tracking' } }),
          pet('pet-00000002', { actorId: 'chili', quality: { state: 'limited' } }),
          pet('pet-00000003', { actorId: 'chili', quality: { state: 'last-known' } }),
          pet('pet-00000004', { actorId: 'stranger', quality: { state: 'tracking' } }),
        ],
      });
    });
    render(<LiveRoster />);
    const texts = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(texts).toEqual([
      'Chili is here',
      'Chili is here, position uncertain',
      expect.stringMatching(/^Chili was last seen here \d+ (min|h|days?) ago$/),
      'Something is moving here',
    ]);
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.05} />
      </svg>,
    );
    const marks = [...container.querySelectorAll<SVGGElement>('.map-live')];
    expect(marks.map((mark) => mark.querySelector('text')?.textContent ?? null)).toEqual([
      'Chili',
      'Chili',
      expect.stringMatching(/^Chili, \d+ (min|h|days?) ago$/),
      null,
    ]);
    const colours = marks.map((mark) => mark.style.fill);
    expect(colours[0]).not.toBe('');
    expect(new Set(colours.slice(0, 3)).size).toBe(1);
    expect(colours[3]).not.toBe(colours[0]);
    act(() => actorStore.setActors([]));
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

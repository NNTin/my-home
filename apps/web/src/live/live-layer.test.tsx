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
import { useThree } from '@react-three/fiber';
import { act, useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorStore } from '../actors/store';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { applyLiveMessage } from '../live-feed/feed';
import { GLIDE_MS } from '../live-feed/glide';
import {
  levelShown,
  LiveMarkers,
  LiveRoster,
  MapLive,
  markerStyle,
  rosterText,
} from './live-layer';
import { seenCats } from './seen-cats';
import { markerBody, placePhone } from './figures';
import { applyLiveStatus, clearLiveStatus } from './status-store';

const statusChunk = vi.hoisted(() => ({ requested: 0 }));
vi.mock('./live-status', async (original) => {
  statusChunk.requested += 1;
  return original();
});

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

  it('knows a tracked entity and a limited one by quality alone', () => {
    expect(markerStyle(undefined)).toEqual({ tracked: false, limited: false });
    expect(markerStyle({ state: 'tracking', confidence: 0.6 })).toEqual({
      tracked: true,
      limited: false,
    });
    expect(markerStyle({ state: 'limited' })).toEqual({ tracked: true, limited: true });
    const text = (
      category: 'person' | 'robot' | 'agent',
      quality?: { state: 'tracking' | 'limited' },
    ) => rosterText({ category, quality });
    expect(text('person')).toBe('Someone is walking here');
    expect(text('person', { state: 'tracking' })).toBe('Someone is here');
    expect(text('person', { state: 'limited' })).toBe('Someone is here, position uncertain');
    expect(text('robot', { state: 'tracking' })).toBe('Something is moving here');
    expect(text('agent')).toBe('An agent is working here');
    const agent = { slot: 2, role: 'worker', activity: 'code', spotId: 'desk:1' } as const;
    expect(rosterText({ category: 'agent', agent })).toBe('Bo is working here');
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

  it('draws, lists and maps no pet, known or not, and hands the known cats to their actors', async () => {
    const pet = (entityId: string, extra: Partial<LiveEntity>): LiveEntity => ({
      ...entity(entityId),
      category: 'pet',
      source: 'camera-track',
      ...extra,
    });
    const rest = { levelId: 'ground', x: 0, z: 0, yaw: 0, state: 'sit' as const };
    act(() => {
      actorStore.setActors([
        { id: 'chili', name: 'Chili', model: 'cat.chili', rest },
        { id: 'pepper', name: 'Pepper', model: 'cat.pepper', rest },
      ]);
      applyLiveMessage({
        type: 'snapshot',
        entities: [
          entity('walker-0001'),
          pet('pet-00000001', { actorId: 'chili', quality: { state: 'tracking' } }),
          pet('pet-00000002', {
            actorId: 'pepper',
            quality: { state: 'last-known' },
            pose: { position: { x: 3, y: 0, z: 4 }, levelId: 'souterrain' },
          }),
          pet('pet-00000003', { actorId: 'stranger', quality: { state: 'tracking' } }),
          pet('pet-00000004', { quality: { state: 'tracking' } }),
        ],
      });
    });
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId={undefined} levels={view.levels} visibility={view} />,
    );
    expect(renderer.scene.children[0]?.children).toHaveLength(1);
    expect(actorStore.seen()).toEqual(
      new Map([
        [
          'chili',
          { x: 1, y: 0, z: 2, levelId: 'ground', updatedAt: entity('x').updatedAt, resting: false },
        ],
        [
          'pepper',
          {
            x: 3,
            y: 0,
            z: 4,
            levelId: 'souterrain',
            updatedAt: entity('x').updatedAt,
            resting: true,
          },
        ],
      ]),
    );
    render(<LiveRoster />);
    expect(screen.getAllByRole('listitem').map((item) => item.dataset.entity)).toEqual([
      'walker-0001',
    ]);
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.05} />
      </svg>,
    );
    expect(
      [...container.querySelectorAll<SVGGElement>('.map-live')].map((mark) => mark.dataset.entity),
    ).toEqual(['walker-0001']);
    await act(async () => renderer.unmount());
    expect(actorStore.seen().size).toBe(0);
    act(() => actorStore.setActors([]));
  });

  it('follows a known cat where it is seen live rather than where it was last seen', () => {
    const at = (entityId: string, x: number, state: 'tracking' | 'last-known', time: string) => ({
      ...entity(entityId),
      category: 'pet' as const,
      source: 'camera-track' as const,
      actorId: 'chili',
      quality: { state },
      pose: { position: { x, y: 0, z: 0 } },
      updatedAt: time,
    });
    const seen = seenCats(
      [
        at('pet-00000001', 1, 'last-known', '2026-12-09T10:05:00.000Z'),
        at('pet-00000002', 2, 'tracking', '2026-12-09T10:00:00.000Z'),
        at('pet-00000003', 3, 'tracking', '2026-12-09T10:01:00.000Z'),
      ],
      ['chili'],
    );
    expect(seen.get('chili')).toMatchObject({ x: 3, resting: false, levelId: undefined });
    expect(seenCats([at('pet-00000001', 1, 'tracking', 'x')], []).size).toBe(0);
  });

  it('draws no marker for an agent, which its own chunk draws, and names it in the list and on the map', async () => {
    const agent: LiveEntity = {
      ...entity('agent-00001', { yaw: 0 }),
      category: 'agent',
      source: 'synthetic',
      agent: { slot: 1, role: 'worker', activity: 'code', spotId: 'desk:1' },
    };
    applyLiveMessage({ type: 'snapshot', entities: [agent, entity('walker-0001')] });
    const renderer = await ReactThreeTestRenderer.create(
      <LiveMarkers homeId={undefined} levels={view.levels} visibility={view} />,
    );
    expect(renderer.scene.children[0]?.children).toHaveLength(1);
    await renderer.unmount();
    render(<LiveRoster />);
    expect(screen.getByText('Ada is working here')).toBeTruthy();
    agent.pose.levelId = 'ground';
    applyLiveMessage({ type: 'snapshot', entities: [agent] });
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.1} turn={30} />
      </svg>,
    );
    const mark = container.querySelector<SVGGElement>('.map-live[data-entity="agent-00001"]');
    expect(mark?.querySelector('[data-name]')?.textContent).toBe('Ada');
    expect(mark?.querySelector('[data-name]')?.getAttribute('transform')).toMatch(
      /^rotate\(-30\.00 /,
    );
    expect(mark?.querySelector('title')?.textContent).toBe('Ada is working here');
  });

  it('writes the names of agents who share a spot once, beside the first of them', () => {
    const agentAt = (entityId: string, slot: number, spotId: string, x: number): LiveEntity => ({
      ...entity(entityId, { yaw: 0, levelId: 'ground' }),
      pose: { position: { x, y: 0, z: 0 }, yaw: 0, levelId: 'ground' },
      category: 'agent',
      source: 'agent-activity',
      agent: { slot, role: 'worker', activity: 'wait', spotId },
    });
    applyLiveMessage({
      type: 'snapshot',
      entities: [
        agentAt('agent-00005', 5, 'reception-wait', 0.6),
        agentAt('agent-00001', 1, 'reception-wait', 0),
        agentAt('agent-00002', 2, 'desk:1', 3),
      ],
    });
    const { container } = render(
      <svg>
        <MapLive levelId="ground" groundLevelId="ground" metre={0.1} />
      </svg>,
    );
    const named = [...container.querySelectorAll<SVGTextElement>('[data-name]')].map((text) => [
      text.closest<SVGGElement>('.map-live')?.dataset.entity,
      text.textContent,
    ]);
    expect(named).toEqual([
      ['agent-00001', 'Ada, Eli'],
      ['agent-00002', 'Bo'],
    ]);
    expect(container.querySelectorAll('.map-live')).toHaveLength(3);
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

describe('a pose that a keepalive repeats', () => {
  const walker = entity('walker-0001', { yaw: 1 });
  const phone: LiveEntity = {
    ...entity('phone-00001', { yaw: 0, device: { height: 1.2, pitch: 0.1, roll: 0.2 } }),
    source: 'android-tracking',
    quality: { state: 'tracking' },
  };
  const again = (one: LiveEntity): LiveEntity => ({
    ...structuredClone(one),
    updatedAt: '2026-12-09T10:00:01.000Z',
  });

  async function atRest(shared: LiveEntity) {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const requested = vi.fn();
    const setMoving = vi.fn();
    const frame = { setMoving };
    const CountsFrames = () => {
      const set = useThree((state) => state.set);
      useLayoutEffect(() => set({ invalidate: requested }), [set]);
      return null;
    };
    const layer = (maxLevelIndex: number) => (
      <>
        <CountsFrames />
        <LiveMarkers
          homeId="home"
          levels={view.levels}
          visibility={{ ...view, maxLevelIndex }}
          frame={frame}
        />
      </>
    );
    act(() => applyLiveMessage({ type: 'snapshot', entities: [shared] }));
    const renderer = await ReactThreeTestRenderer.create(layer(1));
    const after = async (ms: number) => {
      now += ms;
      await renderer.advanceFrames(1, 16);
    };
    await after(0);
    await after(GLIDE_MS + 1);
    requested.mockClear();
    setMoving.mockClear();
    return {
      requested,
      setMoving,
      after,
      cutAt: (index: number) => renderer.update(layer(index)),
      marker: () => {
        const instance = renderer.scene.children[0]?.children[0]?.instance;
        if (!instance) throw new Error('expected a marker');
        return instance;
      },
      send: (next: LiveEntity) => act(() => applyLiveMessage({ type: 'pose', entity: next })),
      close: () => renderer.unmount(),
    };
  }

  afterEach(() => void vi.restoreAllMocks());

  it.each([
    ['walker', walker],
    ['tracked phone', phone],
  ])('starts no glide and asks for no frame for a %s', async (_, shared) => {
    const { requested, setMoving, after, send, close } = await atRest(shared);
    send(again(shared));
    expect(requested).not.toHaveBeenCalled();
    await after(GLIDE_MS / 2);
    expect(requested).not.toHaveBeenCalled();
    expect(setMoving).not.toHaveBeenCalled();
    await close();
  });

  it('starts no glide and asks for no frame when a write changes only the confidence', async () => {
    const seen = (confidence: number): LiveEntity => ({
      ...again(phone),
      quality: { state: 'tracking', confidence },
    });
    const { requested, setMoving, after, send, close } = await atRest(seen(0.81));
    send(seen(0.84));
    await after(GLIDE_MS / 2);
    expect(requested).not.toHaveBeenCalled();
    expect(setMoving).not.toHaveBeenCalled();
    await close();
  });

  it('leaves a glide on its way to the same place alone', async () => {
    const { after, marker, send, close } = await atRest(walker);
    const moved = entity('walker-0001', { yaw: 1, position: { x: 2, y: 0, z: 2 } });
    send(moved);
    await after(GLIDE_MS / 2);
    send(again(moved));
    await after(GLIDE_MS / 2);
    expect(marker().position.x).toBe(2);
    await close();
  });

  it.each([
    ['place', { position: { x: 1.5, y: 0, z: 2 } }],
    ['heading', { yaw: 1.5 }],
    ['device', { device: { height: 1, pitch: 0, roll: 0 } }],
  ])('still glides to a new %s', async (_, change) => {
    const { requested, setMoving, after, send, close } = await atRest(walker);
    send({ ...walker, pose: { ...walker.pose, ...change } });
    expect(requested).toHaveBeenCalled();
    await after(GLIDE_MS / 2);
    expect(setMoving.mock.calls).toEqual([['live', true]]);
    await after(GLIDE_MS);
    expect(setMoving.mock.calls).toEqual([
      ['live', true],
      ['live', false],
    ]);
    await close();
  });

  it('is still drawn anew when its quality changes, and hidden and shown with its level', async () => {
    const { requested, after, cutAt, marker, send, close } = await atRest(phone);
    send({ ...again(phone), quality: { state: 'limited' } });
    expect(requested).toHaveBeenCalled();
    await cutAt(0);
    await after(16);
    expect(marker().visible).toBe(false);
    requested.mockClear();
    await cutAt(1);
    expect(requested).toHaveBeenCalled();
    await after(16);
    expect(marker().visible).toBe(true);
    await close();
  });
});

describe('the status of the services', () => {
  it('fetches its chunk only once the loading screen has gone, though the feed has a status', async () => {
    beginLoading('viewer');
    try {
      act(() =>
        applyLiveStatus({
          type: 'snapshot',
          entities: [],
          status: [
            {
              statusId: 'first-floor-server-rack-1/unit-2',
              state: 'ok',
              observedAt: '2026-12-28T10:00:00.000Z',
            },
          ],
        }),
      );
      render(<LiveRoster />);
      for (let round = 0; round < 10; round += 1) await act(async () => undefined);
      expect(statusChunk.requested).toBe(0);
      expect(screen.queryByTestId('live-status')).toBeNull();

      act(() => stopLoading());
      expect(await screen.findByTestId('live-status')).toHaveTextContent('Database: ok');
      expect(statusChunk.requested).toBe(1);
    } finally {
      act(() => clearLiveStatus());
      resetLoadingForTests();
    }
  });
});

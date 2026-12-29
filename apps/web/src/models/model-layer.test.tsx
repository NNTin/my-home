import { useFrame, useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { render, screen } from '@testing-library/react';
import { act, useLayoutEffect } from 'react';
import { Texture } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../actors/actor';
import { PETS_KEY } from '../actors/settings';
import { actorStore } from '../actors/store';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { idleAtOnce, testModel } from '../test/models';
import { twoRooms } from '../test/navWorld';
import type { LoadedModel } from './instance';
import { loadModel } from './load';
import { ActorModels, ActorRoster } from './model-layer';

vi.mock('./load', () => ({ loadModel: vi.fn() }));

const chili: Actor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: { levelId: 'low', x: 2.05, z: 2.05, yaw: 1, state: 'sit' },
};
const levels = [
  { id: 'low', index: 0, elevation: 0 },
  { id: 'high', index: 1, elevation: 1 },
];
const world = twoRooms();
const attribute = (name: string) => document.documentElement.getAttribute(`data-app-${name}`);
const settle = (run: () => void = () => {}) =>
  ReactThreeTestRenderer.act(async () => {
    run();
    await Promise.resolve();
  });

function Drawing() {
  useFrame(({ gl }) => void (gl.info.render.frame += 1));
  return null;
}

function Uploads({ into }: { into: string[] }) {
  const get = useThree((s) => s.get);
  useLayoutEffect(() => {
    vi.spyOn(get().gl, 'initTexture').mockImplementation((texture) => void into.push(texture.name));
  }, [get, into]);
  return null;
}

function coated(name: string): LoadedModel {
  const texture = new Texture();
  texture.name = name;
  return { ...testModel(), texture };
}

function frameSource() {
  const moving = new Set<string>();
  return {
    moving,
    device: 'desktop' as const,
    materialsChanged: vi.fn(),
    setMoving: (source: string, on: boolean) =>
      void (on ? moving.add(source) : moving.delete(source)),
  };
}

const onSettled = vi.fn();
type Layer = Partial<Parameters<typeof ActorModels>[0]>;

const mount = (props: Layer = {}) =>
  ReactThreeTestRenderer.create(
    <>
      <Drawing />
      <ActorModels
        actors={[chili]}
        levels={levels}
        world={world}
        onCanvas={() => true}
        swallowNextClick={vi.fn()}
        onSettled={onSettled}
        {...props}
      />
    </>,
  );

type Mounted = Awaited<ReturnType<typeof mount>>;
const actorOf = (renderer: Mounted) => {
  const actor = renderer.scene.children.at(-1)?.children[0]?.instance;
  if (!actor) throw new Error('no actor drawn');
  return actor;
};

async function frames(renderer: Mounted, count: number, ms = 100) {
  for (let i = 0; i < count; i++) {
    vi.advanceTimersByTime(ms);
    await renderer.advanceFrames(1, ms);
  }
}

beforeEach(() => {
  idleAtOnce(vi.stubGlobal);
  onSettled.mockReset();
  vi.mocked(loadModel).mockReset();
  vi.mocked(loadModel).mockResolvedValue(testModel());
  act(() => {
    actorStore.setActors([chili]);
    actorStore.setWander(false);
  });
});

afterEach(() => {
  act(() => {
    actorStore.setActors([]);
    actorStore.see(new Map());
  });
  localStorage.removeItem(PETS_KEY);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetLoadingForTests();
  document.getElementById('boot')?.remove();
});

describe('the actors in the scene', () => {
  it('draws nothing while the model is fetched, then says ready and draws the actor at rest', async () => {
    let arrive: (model: LoadedModel) => void = () => {};
    vi.mocked(loadModel).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const frame = frameSource();
    const renderer = await mount({ frame, world: undefined });
    expect(onSettled).not.toHaveBeenCalled();
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(0);

    await settle(() => arrive(testModel()));
    await renderer.advanceFrames(2, 16);
    expect(onSettled.mock.calls).toEqual([['ready']]);
    expect(frame.materialsChanged).toHaveBeenCalledTimes(1);
    const actor = actorOf(renderer);
    expect(actor.position.toArray()).toEqual([2.05, 0, 2.05]);
    expect(actor.rotation.y).toBe(1);
    expect(actor.getObjectByName('pose_sit')?.visible).toBe(true);
    expect(actor.getObjectByName('pose_stand')?.visible).toBe(false);
    expect(attribute('actors')).toBe('still');
    expect(frame.moving.has('actors')).toBe(false);
    await renderer.unmount();
    expect(attribute('actors')).toBeNull();
  });

  it('uploads one coat per task and draws the cats only once both coats are up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.mocked(loadModel).mockImplementation(async (id) => coated(id));
    const pepper: Actor = { ...chili, id: 'pepper', name: 'Pepper', model: 'cat.pepper' };
    const uploads: string[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <Uploads into={uploads} />
        <ActorModels
          actors={[chili, pepper]}
          levels={levels}
          frame={{ ...frameSource(), device: 'phone' }}
          onCanvas={() => true}
          swallowNextClick={vi.fn()}
          onSettled={onSettled}
        />
      </>,
    );
    await settle();
    expect(vi.mocked(loadModel).mock.calls).toEqual([
      ['cat.chili', 'phone'],
      ['cat.pepper', 'phone'],
    ]);
    expect(uploads).toEqual(['cat.chili']);
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(0);
    await settle(() => vi.advanceTimersByTime(0));
    expect(uploads.slice(0, 2)).toEqual(['cat.chili', 'cat.pepper']);
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(2);
    await renderer.advanceFrames(2, 16);
    expect(onSettled.mock.calls).toEqual([['ready']]);
    await renderer.unmount();
  });

  it('asks for no model while the loading screen is up, and for it once the screen has gone', async () => {
    beginLoading('viewer');
    const renderer = await mount({ frame: frameSource() });
    await settle();
    expect(loadModel).not.toHaveBeenCalled();
    await settle(() => stopLoading());
    expect(loadModel).toHaveBeenCalledTimes(1);
    await renderer.advanceFrames(2, 16);
    expect(onSettled.mock.calls).toEqual([['ready']]);
    await renderer.unmount();
  });

  it('asks for no model once it is gone before the loading screen is', async () => {
    beginLoading('viewer');
    const renderer = await mount({ frame: frameSource() });
    await renderer.unmount();
    stopLoading();
    await settle();
    expect(loadModel).not.toHaveBeenCalled();
  });

  it('waits for an idle moment after the loading screen has gone', async () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
    beginLoading('viewer');
    const renderer = await mount({ frame: frameSource() });
    await settle(() => stopLoading());
    expect(loadModel).not.toHaveBeenCalled();
    await settle(() => idle.forEach((run) => run()));
    expect(loadModel).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });

  it('asks for the model at once where no loading screen is up', async () => {
    vi.stubGlobal('requestIdleCallback', () => 0);
    const renderer = await mount({ frame: frameSource() });
    await settle();
    expect(loadModel).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });

  it('says failed and draws nothing when the model does not arrive', async () => {
    vi.mocked(loadModel).mockRejectedValue(new Error('gone'));
    const frame = frameSource();
    const renderer = await mount({ frame });
    await settle();
    expect(onSettled.mock.calls).toEqual([['failed']]);
    expect(frame.moving.size).toBe(0);
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(0);
    await renderer.unmount();
  });

  it('walks when asked for a trip: standing, moving the view, shown on the map, and back to rest', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const frame = frameSource();
    const renderer = await mount({ frame });
    await settle();
    await frames(renderer, 3);
    const actor = actorOf(renderer);
    const start = actor.position.clone();

    act(() => void actorStore.ask('chili', { kind: 'trip' }));
    await frames(renderer, 25);
    expect(attribute('actors')).toBe('moving');
    expect(frame.moving.has('actors')).toBe(true);
    expect(actor.getObjectByName('pose_stand')?.visible).toBe(true);
    expect(actor.position.distanceTo(start)).toBeGreaterThan(0.2);
    expect(actorStore.shown()[0]).toMatchObject({ moving: true });

    await frames(renderer, 900);
    expect(attribute('actors')).toBe('still');
    expect(frame.moving.has('actors')).toBe(false);
    expect(actorStore.shown()[0]).toMatchObject({ moving: false });
    expect(['sit', 'lie']).toContain(actorStore.shown()[0]?.state);
    await renderer.unmount();
  });

  it('puts a cat the home sees where it was seen, and runs it to where it is seen next', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const renderer = await mount();
    await settle();
    await frames(renderer, 3);
    const actor = actorOf(renderer);
    const seen = { y: 0, levelId: 'low', updatedAt: new Date().toISOString(), resting: false };
    act(() => actorStore.see(new Map([['chili', { ...seen, x: 0.5, z: 2.5 }]])));
    await frames(renderer, 2);
    expect(actor.position.toArray()).toEqual([0.5, 0, 2.5]);
    expect(actorStore.shown()[0]).toMatchObject({ x: 0.5, z: 2.5 });

    act(() => actorStore.see(new Map([['chili', { ...seen, x: 3.5, z: 2.5 }]])));
    const states = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await frames(renderer, 1);
      states.add(actorStore.shown()[0]?.state ?? '');
    }
    expect(states.has('run')).toBe(true);
    expect(actor.position.x).toBeCloseTo(3.5);
    act(() => void actorStore.ask('chili', { kind: 'trip' }));
    await frames(renderer, 20);
    expect(actor.position.x).toBeCloseTo(3.5);
    await renderer.unmount();
  });

  it('starts a new trip on the first frame after a long pause without skipping the first steps', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const renderer = await mount();
    await settle();
    await frames(renderer, 3);
    const actor = actorOf(renderer);
    const start = actor.position.clone();
    vi.advanceTimersByTime(5000);
    act(() => void actorStore.ask('chili', { kind: 'trip' }));
    await frames(renderer, 1);
    expect(actor.position.distanceTo(start)).toBe(0);
    expect(attribute('actors')).toBe('moving');
    await frames(renderer, 3);
    expect(actor.position.distanceTo(start)).toBe(0);
    await renderer.unmount();
  });

  it('requests frames for a head scratch and releases them without moving the cat', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const frame = frameSource();
    const renderer = await mount({ frame, world: undefined });
    await settle();
    await frames(renderer, 3);
    const start = actorOf(renderer).position.clone();
    act(() => void actorStore.ask('chili', { kind: 'pet' }));
    await frames(renderer, 2);
    expect(attribute('actors')).toBe('moving');
    await frames(renderer, 22);
    expect(attribute('actors')).toBe('still');
    expect(frame.moving.size).toBe(0);
    expect(actorOf(renderer).position.equals(start)).toBe(true);
    await renderer.unmount();
  });

  it('resumes a scratch where it was when the tab became hidden', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const renderer = await mount({ world: undefined });
    await settle();
    await frames(renderer, 3);
    act(() => void actorStore.ask('chili', { kind: 'pet' }));
    await frames(renderer, 4);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await frames(renderer, 2, 30000);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await frames(renderer, 1);
    expect(attribute('actors')).toBe('moving');
    await frames(renderer, 20);
    expect(attribute('actors')).toBe('still');
    hidden.mockRestore();
    await renderer.unmount();
  });

  it('keeps an order that comes before the navigation is built, and follows it then', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const renderer = await mount();
    await settle();
    const start = actorOf(renderer).position.clone();
    act(() => void actorStore.ask('chili', { kind: 'trip' }));
    await renderer.advanceFrames(1, 16);
    expect(actorStore.waiting).toBe(true);
    await frames(renderer, 20);
    expect(actorStore.waiting).toBe(false);
    expect(actorOf(renderer).position.distanceTo(start)).toBeGreaterThan(0.1);
    await renderer.unmount();
  });

  it('leaves a resting actor exactly where the home put it when the navigation arrives', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const offGrid = { ...chili, rest: { ...chili.rest, x: 2.03, z: 2.08 } };
    act(() => actorStore.setActors([offGrid]));
    const renderer = await mount({ actors: [offGrid] });
    await settle();
    await frames(renderer, 30);
    expect(actorOf(renderer).position.toArray()).toEqual([2.03, 0, 2.08]);
    expect(actorStore.shown()[0]).toMatchObject({ x: 2.03, z: 2.08, moving: false });
    await renderer.unmount();
  });

  it('follows an order to a place', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const renderer = await mount();
    await settle();
    await frames(renderer, 3);
    const { buildNav, nearestNode } = await import('./walking/nav');
    const nav = buildNav(world);
    const node = nearestNode(nav, [7, 2.5], 0, 0.2);
    if (node === undefined) throw new Error('no node');
    act(() => void actorStore.ask('chili', { kind: 'goto', node }));
    await frames(renderer, 250);
    expect(actorOf(renderer).position.x).toBeCloseTo(nav.nodes[node]?.x ?? 0, 5);
    expect(actorOf(renderer).position.z).toBeCloseTo(nav.nodes[node]?.z ?? 0, 5);
    await renderer.unmount();
  });

  it('wanders by itself when the device lets it, woken by a timer while nothing is drawn', async () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    const renderer = await mount();
    await settle();
    await frames(renderer, 3);
    const start = actorOf(renderer).position.clone();
    act(() => actorStore.setWander(true));
    await frames(renderer, 2);
    await ReactThreeTestRenderer.act(async () => vi.advanceTimersByTime(90_000));
    await frames(renderer, 30);
    expect(actorOf(renderer).position.distanceTo(start)).toBeGreaterThan(0.2);
    await renderer.unmount();
  });

  it('hides an actor on a level that is not shown', async () => {
    const renderer = await mount({ visibility: { maxLevelIndex: 1, hiddenLevels: ['low'] } });
    await settle();
    await renderer.advanceFrames(2, 16);
    expect(actorOf(renderer).visible).toBe(false);
    await renderer.unmount();
  });

  it('selects the actor by a click on it, on the canvas only, and rings it', async () => {
    const onCanvas = vi.fn(() => false);
    const renderer = await mount({ onCanvas });
    await settle();
    await renderer.advanceFrames(2, 16);
    const [, , ring, pick] = renderer.scene.children.at(-1)?.children[0]?.children ?? [];
    if (!pick || !ring) throw new Error('nothing to click');
    const click = { button: 0, nativeEvent: new Event('click'), stopPropagation: vi.fn() };
    await renderer.fireEvent(pick, 'click', click);
    expect(actorStore.selected()).toBeUndefined();
    expect(ring.instance.visible).toBe(false);
    onCanvas.mockReturnValue(true);
    await renderer.fireEvent(pick, 'click', click);
    expect(actorStore.selected()).toBe('chili');
    expect(click.stopPropagation).toHaveBeenCalledTimes(1);
    expect(ring.instance.visible).toBe(true);
    await renderer.unmount();
  });
});

describe('the list of pets', () => {
  it('lists each pet where it is, with a button that sends it for a walk', () => {
    render(<ActorRoster />);
    const item = screen.getByTestId('actor-roster').querySelector('[data-actor=chili]');
    expect(item?.getAttribute('data-x')).toBe('2.05');
    expect(item?.getAttribute('data-state')).toBe('sit');
    const button = screen.getByRole('button', { name: 'Chili: go for a walk' });
    act(() => button.click());
    expect(actorStore.takeCommands()).toEqual([{ id: 'chili', command: { kind: 'trip' } }]);
    act(() =>
      actorStore.show([
        { id: 'chili', levelId: 'low', x: 3, z: 2, yaw: 0, state: 'walk', moving: true },
      ]),
    );
    expect(button).toHaveProperty('disabled', true);
    expect(item?.getAttribute('data-state')).toBe('walk');
    expect(item?.getAttribute('data-x')).toBe('3.00');
  });

  it('offers its walk probe in perf mode only: a short trip for the first pet at rest', () => {
    const plain = render(<ActorRoster />);
    expect(window.__myHomeWalk).toBeUndefined();
    plain.unmount();
    const probed = render(<ActorRoster probe />);
    expect(window.__myHomeWalk?.short()).toBe('chili');
    expect(actorStore.takeCommands()).toEqual([
      { id: 'chili', command: { kind: 'trip', short: true } },
    ]);
    act(() =>
      actorStore.show(
        actorStore.shown().map((pet) => ({ ...pet, state: 'walk' as const, moving: true })),
      ),
    );
    expect(window.__myHomeWalk?.short()).toBeUndefined();
    expect(actorStore.takeCommands()).toEqual([]);
    probed.unmount();
    expect(window.__myHomeWalk).toBeUndefined();
  });

  it('pets the selected cat from the roster and stops listening for a destination', () => {
    render(<ActorRoster />);
    act(() => actorStore.select('chili'));
    act(() => screen.getByText('Pet Chili').click());
    expect(actorStore.selected()).toBeUndefined();
    expect(actorStore.takeCommands()).toEqual([{ id: 'chili', command: { kind: 'pet' } }]);
  });

  it('lets a pet be picked to be sent somewhere, and says that it listens', () => {
    render(<ActorRoster />);
    const send = screen.getByRole('button', { name: 'Chili: send somewhere' });
    expect(screen.getByRole('status').textContent).toBe('');
    act(() => send.click());
    expect(actorStore.selected()).toBe('chili');
    expect(send.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain('Chili is listening');
    expect(screen.getByTestId('actor-roster').className).toContain('listening');
    act(() => send.click());
    expect(actorStore.selected()).toBeUndefined();
  });

  it('switches the wandering on and off, and the device remembers', () => {
    render(<ActorRoster />);
    const box = screen.getByRole('switch', { name: 'Pets wander by themselves' });
    expect(box).toHaveProperty('checked', false);
    act(() => box.click());
    expect(actorStore.wander()).toBe(true);
    expect(JSON.parse(localStorage.getItem(PETS_KEY) ?? 'null')).toEqual({ v: 1, value: 'wander' });
  });

  it('says when a seen cat was seen, and sends it nowhere itself', () => {
    render(<ActorRoster />);
    const at = { x: 1, y: 0, z: 1, levelId: 'low', updatedAt: new Date().toISOString() };
    act(() => actorStore.see(new Map([['chili', { ...at, resting: true }]])));
    const item = screen.getByTestId('actor-roster').querySelector('[data-actor=chili]');
    expect(item?.getAttribute('data-seen')).toBe('last-known');
    expect(item).toHaveTextContent('Chili, seen just now');
    expect(screen.getByRole('button', { name: 'Chili: go for a walk' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Chili: send somewhere' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('is not there without a pet', () => {
    act(() => actorStore.setActors([]));
    const { container } = render(<ActorRoster />);
    expect(container.innerHTML).toBe('');
  });
});

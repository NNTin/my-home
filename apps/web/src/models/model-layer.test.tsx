import { useFrame } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actorStore } from '../actors/store';
import { strollMs, type Actor } from '../actors/stroll';
import { testModel } from '../test/models';
import type { LoadedModel } from './instance';
import { loadModel } from './load';
import { ActorModels, ActorRoster } from './model-layer';

vi.mock('./load', () => ({ loadModel: vi.fn() }));

const chili: Actor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: { levelId: 'souterrain', x: 2, z: -3, yaw: 1, state: 'sit' },
  stretch: { x: 2, z: -1 },
};
const levels = [
  { id: 'souterrain', index: 0, elevation: -2.6 },
  { id: 'ground', index: 1, elevation: 0 },
];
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

function frameSource() {
  const moving = new Set<string>();
  return {
    moving,
    materialsChanged: vi.fn(),
    setMoving: (source: string, on: boolean) =>
      void (on ? moving.add(source) : moving.delete(source)),
  };
}

const onSettled = vi.fn();

beforeEach(() => {
  onSettled.mockReset();
  vi.mocked(loadModel).mockReset();
  act(() => actorStore.setActors([chili]));
});

afterEach(() => {
  act(() => actorStore.setActors([]));
  vi.useRealTimers();
});

describe('the actors in the scene', () => {
  it('draws nothing while the model is fetched, then says ready and draws the actor at rest', async () => {
    let arrive: (model: LoadedModel) => void = () => {};
    vi.mocked(loadModel).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const frame = frameSource();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <ActorModels
          actors={[chili]}
          levels={levels}
          frame={frame}
          onCanvas={() => true}
          onSettled={onSettled}
        />
      </>,
    );
    expect(onSettled).not.toHaveBeenCalled();
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(0);

    await settle(() => arrive(testModel()));
    await renderer.advanceFrames(2, 16);
    expect(onSettled.mock.calls).toEqual([['ready']]);
    expect(frame.materialsChanged).toHaveBeenCalledTimes(1);
    const actor = renderer.scene.children.at(-1)?.children[0]?.instance;
    if (!actor) throw new Error('no actor drawn');
    expect(actor.position.toArray()).toEqual([2, -2.6, -3]);
    expect(actor.rotation.y).toBe(1);
    expect(actor.getObjectByName('pose_sit')?.visible).toBe(true);
    expect(actor.getObjectByName('pose_stand')?.visible).toBe(false);
    expect(attribute('actors')).toBe('still');
    expect(frame.moving.has('actors')).toBe(false);
    await renderer.unmount();
    expect(attribute('actors')).toBeNull();
  });

  it('says failed and draws nothing when the model does not arrive', async () => {
    vi.mocked(loadModel).mockRejectedValue(new Error('gone'));
    const frame = frameSource();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <ActorModels
          actors={[chili]}
          levels={levels}
          frame={frame}
          onCanvas={() => true}
          onSettled={onSettled}
        />
      </>,
    );
    await settle();
    expect(onSettled.mock.calls).toEqual([['failed']]);
    expect(frame.moving.size).toBe(0);
    expect(renderer.scene.children.at(-1)?.children).toHaveLength(0);
    await renderer.unmount();
  });

  it('walks the stretch when asked: standing, moving the view, and back to rest', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.mocked(loadModel).mockResolvedValue(testModel());
    const frame = frameSource();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <ActorModels
          actors={[chili]}
          levels={levels}
          frame={frame}
          onCanvas={() => true}
          onSettled={onSettled}
        />
      </>,
    );
    await settle();
    await renderer.advanceFrames(2, 16);
    const actor = renderer.scene.children.at(-1)?.children[0]?.instance;
    if (!actor) throw new Error('no actor drawn');

    act(() => void actorStore.ask('chili'));
    await renderer.advanceFrames(2, 16);
    expect(attribute('actors')).toBe('moving');
    expect(frame.moving.has('actors')).toBe(true);
    expect(actor.getObjectByName('pose_stand')?.visible).toBe(true);

    vi.advanceTimersByTime(strollMs(chili) / 2);
    await renderer.advanceFrames(2, 16);
    expect(actor.position.z).toBeGreaterThan(-3);

    vi.advanceTimersByTime(strollMs(chili));
    await renderer.advanceFrames(2, 16);
    expect(attribute('actors')).toBe('still');
    expect(frame.moving.has('actors')).toBe(false);
    expect(actor.position.toArray()).toEqual([2, -2.6, -3]);
    expect(actor.getObjectByName('pose_sit')?.visible).toBe(true);
    await renderer.unmount();
  });

  it('hides an actor on a level that is not shown', async () => {
    vi.mocked(loadModel).mockResolvedValue(testModel());
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <ActorModels
          actors={[chili]}
          levels={levels}
          visibility={{ maxLevelIndex: 1, hiddenLevels: ['souterrain'] }}
          onCanvas={() => true}
          onSettled={onSettled}
        />
      </>,
    );
    await settle();
    await renderer.advanceFrames(2, 16);
    expect(renderer.scene.children.at(-1)?.children[0]?.instance.visible).toBe(false);
    await renderer.unmount();
  });

  it('starts a stroll by a click on the actor, on the canvas only', async () => {
    vi.mocked(loadModel).mockResolvedValue(testModel());
    const onCanvas = vi.fn(() => false);
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Drawing />
        <ActorModels actors={[chili]} levels={levels} onCanvas={onCanvas} onSettled={onSettled} />
      </>,
    );
    await settle();
    await renderer.advanceFrames(2, 16);
    const pick = renderer.scene.children.at(-1)?.children[0]?.children[2];
    if (!pick) throw new Error('nothing to click');
    const click = { button: 0, nativeEvent: new Event('click'), stopPropagation: vi.fn() };
    await renderer.fireEvent(pick, 'click', click);
    expect(actorStore.waiting).toBe(false);
    onCanvas.mockReturnValue(true);
    await renderer.fireEvent(pick, 'click', click);
    expect(actorStore.waiting).toBe(true);
    expect(click.stopPropagation).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });
});

describe('the roster of actors', () => {
  it('lists each actor where it is, with a button that sends it for a walk', () => {
    render(<ActorRoster />);
    const item = screen.getByTestId('actor-roster').querySelector('[data-actor=chili]');
    expect(item?.getAttribute('data-x')).toBe('2.00');
    expect(item?.getAttribute('data-z')).toBe('-3.00');
    expect(item?.getAttribute('data-state')).toBe('sit');
    const button = screen.getByRole('button', { name: 'Chili: go for a walk' });
    act(() => button.click());
    expect(actorStore.waiting).toBe(true);
    act(() => void actorStore.tick(0));
    expect(button).toHaveProperty('disabled', true);
    expect(item?.getAttribute('data-state')).toBe('walk');
  });

  it('is not there without an actor', () => {
    act(() => actorStore.setActors([]));
    const { container } = render(<ActorRoster />);
    expect(container.innerHTML).toBe('');
  });
});

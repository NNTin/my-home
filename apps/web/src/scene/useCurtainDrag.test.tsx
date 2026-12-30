import { HomeModel, HomeSeed, type ParamValues } from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useLayoutEffect } from 'react';
import { EventDispatcher, Mesh, Object3D, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { curtainOf, curtainStore } from '../curtains/curtainState';
import { CurtainPanels } from './CurtainPanels';
import { startsSlide, type SlideEvent } from './useCurtainDrag';

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));
const scene = buildHome(
  model,
  new Map<string, ParamValues>(seed.openingOverrides.map((o) => [o.useId, o.params])),
);
const found = <T,>(value: T | undefined): T => {
  if (value === undefined) throw new Error('the south window hangs a curtain');
  return value;
};
const south = found(scene.openings.find((o) => o.id === 'window-souterrain-living-room-south'));
const curtain = found(curtainOf(south));

const controls = Object.assign(new EventDispatcher(), { enabled: true });

function Controls() {
  const set = useThree((s) => s.set);
  useLayoutEffect(() => set({ controls }), [set]);
  return null;
}

type Handlers = Partial<Record<string, (e: SlideEvent) => void>>;

async function panels(selected: boolean) {
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <Controls />
      <CurtainPanels curtain={curtain} use={south} selected={selected} />
    </>,
  );
  const group = renderer.scene.children[0];
  const handlers: Handlers = group?.props ?? {};
  return { renderer, handlers, object: group?.instance };
}

function firstMesh(object: Object3D): Object3D | undefined {
  let found: Object3D | undefined;
  object.traverse((o) => {
    if (!found && 'isMesh' in o) found = o;
  });
  return found;
}

function press(
  object: Object3D = new Object3D(),
  { pointerId = 1, isPrimary = true, x = 0, front = firstMesh(object) } = {},
) {
  const canvas = document.createElement('canvas');
  const target = {
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
  };
  const stopPropagation = vi.fn();
  const event: SlideEvent = {
    pointerId,
    stopPropagation,
    target,
    eventObject: object,
    point: new Vector3(0, 2, 0),
    pointer: new Vector2(x, 0),
    intersections: front ? [{ object: front }] : [],
    nativeEvent: { button: 0, isPrimary, target: canvas, pointerId },
  };
  return { event, stopPropagation, target };
}

afterEach(() => {
  curtainStore.clear();
  controls.enabled = true;
});

describe('a press on a curtain', () => {
  it('starts a slide only for a selected window, with the left button or one finger', () => {
    expect(startsSlide(true, { pointerId: 1, button: 0, isPrimary: true })).toBe(true);
    expect(startsSlide(false, { pointerId: 1, button: 0, isPrimary: true })).toBe(false);
    expect(startsSlide(true, { pointerId: 1, button: 2, isPrimary: true })).toBe(false);
    expect(startsSlide(true, { pointerId: 2, button: 0, isPrimary: false })).toBe(false);
  });

  it('on a selected window’s panel slides it and holds the orbit until it lets go', async () => {
    const { renderer, handlers, object } = await panels(true);
    const down = press(object, { x: 0.2 });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(down.event));
    expect(down.stopPropagation).toHaveBeenCalled();
    expect(down.target.setPointerCapture).toHaveBeenCalledWith(1);
    expect(controls.enabled).toBe(false);
    expect(curtainStore.target(curtain).motion).toBe('follow');
    await ReactThreeTestRenderer.act(async () => handlers.onPointerUp?.(down.event));
    expect(controls.enabled).toBe(true);
    expect(down.target.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(curtainStore.target(curtain).motion).toBe('spring');
    await renderer.unmount();
  });

  it('while the curtain still springs, grabs it where it is shown, not where it is going', async () => {
    const { renderer, handlers, object } = await panels(true);
    await ReactThreeTestRenderer.act(async () => void curtainStore.set(curtain, 1));
    const down = press(object, { x: 0.2 });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(down.event));
    expect(curtainStore.target(curtain)).toEqual({ closed: 0, motion: 'follow' });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerUp?.(down.event));
    await renderer.unmount();
  });

  it('behind a wall is left to the orbit: the panel must be the first thing drawn there', async () => {
    const { renderer, handlers, object } = await panels(true);
    const wall = press(object, { front: new Mesh() });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(wall.event));
    expect(wall.stopPropagation).not.toHaveBeenCalled();
    expect(controls.enabled).toBe(true);
    await renderer.unmount();
  });

  it('on an unselected window’s panel is left to the orbit', async () => {
    const { renderer, handlers } = await panels(false);
    expect(handlers.onPointerDown).toBeUndefined();
    expect(controls.enabled).toBe(true);
    expect(curtainStore.target(curtain)).toEqual({ closed: 0, motion: 'spring' });
    await renderer.unmount();
  });

  it('never slides with a second finger, and a second finger ends a slide', async () => {
    const { renderer, handlers, object } = await panels(true);
    const second = press(object, { pointerId: 2, isPrimary: false });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(second.event));
    expect(second.stopPropagation).not.toHaveBeenCalled();
    expect(controls.enabled).toBe(true);

    const first = press(object, { x: 0.2 });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(first.event));
    expect(controls.enabled).toBe(false);
    await ReactThreeTestRenderer.act(async () =>
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2 })),
    );
    expect(controls.enabled).toBe(true);
    await renderer.unmount();
  });
});

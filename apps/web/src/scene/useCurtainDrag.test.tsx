import { HomeModel, HomeSeed, type ParamValues } from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import { Box3, BoxGeometry, Mesh, Object3D, PerspectiveCamera, Ray, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { curtainOf, curtainStore } from '../curtains/curtainState';
import { CurtainPanels } from './CurtainPanels';
import { orbitHeld } from './orbitHold';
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

type Handlers = Partial<Record<string, (e: SlideEvent) => void>>;

let canvas: HTMLCanvasElement | undefined;

function Canvas() {
  const element = useThree((s) => s.gl.domElement);
  useEffect(() => {
    canvas = element;
  }, [element]);
  return null;
}

const pressed = () => canvas?.dataset.curtainPress;

const hung = (selected: boolean, use: typeof south = south) => (
  <group>
    <CurtainPanels curtain={curtain} use={use} selected={selected} />
    <Canvas />
  </group>
);

async function panels(selected: boolean) {
  const renderer = await ReactThreeTestRenderer.create(hung(selected));
  const group = renderer.scene.children[0]?.children[0];
  const handlers: Handlers = group?.props ?? {};
  return { renderer, handlers, object: group?.instance };
}

async function sliding() {
  const shown = await panels(true);
  const down = press(shown.object, { x: 0.2 });
  await ReactThreeTestRenderer.act(async () => shown.handlers.onPointerDown?.(down.event));
  expect(orbitHeld()).toBe(true);
  return { ...shown, down };
}

const released = () => {
  expect(orbitHeld()).toBe(false);
  expect(curtainStore.target(curtain).motion).toBe('spring');
};

const onWindow = (type: string, pointerId: number) =>
  ReactThreeTestRenderer.act(
    async () => void window.dispatchEvent(new PointerEvent(type, { pointerId })),
  );

function firstMesh(object: Object3D): Object3D | undefined {
  let found: Object3D | undefined;
  object.traverse((o) => {
    if (!found && 'isMesh' in o) found = o;
  });
  return found;
}

function towards(object: Object3D, from = 3) {
  const front = firstMesh(object);
  const centre = front ? new Box3().setFromObject(front).getCenter(new Vector3()) : new Vector3();
  return new Ray(centre.clone().setZ(centre.z + from), new Vector3(0, 0, -1));
}

function wallBefore(object: Object3D) {
  const ray = towards(object, 1.5);
  const wall = new Mesh(new BoxGeometry(6, 6, 0.1));
  wall.position.copy(ray.origin);
  wall.updateMatrixWorld();
  return wall;
}

function press(object: Object3D = new Object3D(), { pointerId = 1, isPrimary = true, x = 0 } = {}) {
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
    ray: towards(object),
    camera: new PerspectiveCamera(),
    nativeEvent: { button: 0, isPrimary, target: canvas, pointerId },
  };
  return { event, stopPropagation, target };
}

afterEach(() => {
  curtainStore.clear();
});

describe('the canvas names where to press the selected panel', () => {
  const aim = () => ({ curtain: canvas?.dataset.curtain, at: canvas?.dataset.curtainAt });

  it('only while it rests, with the state it rests in, so a check never aims at a panel about to slide', async () => {
    const { renderer } = await panels(true);
    await renderer.advanceFrames(1, 0.016);
    const open = aim();
    expect(open.curtain).toMatch(/^\S+ \S+ \S+$/);
    expect(open.at).toBe('0');
    await ReactThreeTestRenderer.act(async () => void curtainStore.set(curtain, 1));
    await renderer.advanceFrames(1, 0.016);
    expect(aim()).toEqual({ curtain: undefined, at: undefined });
    for (let frame = 0; frame < 120 && aim().at === undefined; frame++)
      await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.05));
    const closed = aim();
    expect(closed.at).toBe('1');
    expect(closed.curtain).not.toBe(open.curtain);
    await renderer.unmount();
    expect(aim()).toEqual({ curtain: undefined, at: undefined });
  });
});

describe('the canvas tells what the last press on the selected window did', () => {
  it('slid the panel', async () => {
    const { renderer } = await sliding();
    expect(pressed()).toBe('slid the panel');
    await renderer.unmount();
  });

  it('never reached the panel, when the press reached the canvas and not the panel', async () => {
    const { renderer } = await panels(true);
    await ReactThreeTestRenderer.act(
      async () => void canvas?.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 })),
    );
    expect(pressed()).toMatch(/^never reached the panel: it missed, or a nearer piece took it; /);
    expect(pressed()).toContain('0.00 closed');
    await renderer.unmount();
  });

  it('what covers the panel, and how far in front of it', async () => {
    const { renderer, handlers, object } = await panels(true);
    renderer.scene.instance.add(wallBefore(object ?? new Object3D()));
    const wall = press(object);
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(wall.event));
    expect(pressed()).toMatch(/^covered by Mesh -?\d+\.\d\d m in front of the panel$/);
    await renderer.unmount();
  });

  it('a second finger, which slides nothing', async () => {
    const { renderer, handlers, object } = await panels(true);
    const second = press(object, { pointerId: 2, isPrimary: false });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(second.event));
    expect(pressed()).toBe('not a primary press');
    await renderer.unmount();
  });

  it('a slide the browser cancelled', async () => {
    const { renderer } = await sliding();
    await onWindow('pointercancel', 1);
    expect(pressed()).toBe('cancelled by the browser');
    await renderer.unmount();
  });

  it('nothing once the window is no longer selected', async () => {
    const { renderer } = await sliding();
    await renderer.update(hung(false));
    expect(pressed()).toBeUndefined();
    await renderer.unmount();
  });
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
    expect(orbitHeld()).toBe(true);
    expect(curtainStore.target(curtain).motion).toBe('follow');
    await ReactThreeTestRenderer.act(async () => handlers.onPointerUp?.(down.event));
    expect(orbitHeld()).toBe(false);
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
    renderer.scene.instance.add(wallBefore(object ?? new Object3D()));
    const wall = press(object);
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(wall.event));
    expect(wall.stopPropagation).not.toHaveBeenCalled();
    expect(orbitHeld()).toBe(false);
    await renderer.unmount();
  });

  it('on an unselected window’s panel is left to the orbit', async () => {
    const { renderer, handlers } = await panels(false);
    expect(handlers.onPointerDown).toBeUndefined();
    expect(orbitHeld()).toBe(false);
    expect(curtainStore.target(curtain)).toEqual({ closed: 0, motion: 'spring' });
    await renderer.unmount();
  });

  it('never slides with a second finger, and a second finger ends a slide', async () => {
    const { renderer, handlers, object } = await panels(true);
    const second = press(object, { pointerId: 2, isPrimary: false });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(second.event));
    expect(second.stopPropagation).not.toHaveBeenCalled();
    expect(orbitHeld()).toBe(false);

    const first = press(object, { x: 0.2 });
    await ReactThreeTestRenderer.act(async () => handlers.onPointerDown?.(first.event));
    expect(orbitHeld()).toBe(true);
    await onWindow('pointerdown', 2);
    released();
    await renderer.unmount();
  });
});

describe('a slide lets the orbit go and the curtain spring', () => {
  it('when the pointer is cancelled on the panel', async () => {
    const { renderer, handlers, down } = await sliding();
    await ReactThreeTestRenderer.act(async () => handlers.onPointerCancel?.(down.event));
    released();
    expect(down.target.releasePointerCapture).toHaveBeenCalledWith(1);
    await renderer.unmount();
  });

  it('when its pointer lifts anywhere, and not for another pointer', async () => {
    const { renderer } = await sliding();
    await onWindow('pointerup', 2);
    expect(orbitHeld()).toBe(true);
    await onWindow('pointerup', 1);
    released();
    await renderer.unmount();
  });

  it('when its pointer is cancelled anywhere', async () => {
    const { renderer } = await sliding();
    await onWindow('pointercancel', 1);
    released();
    await renderer.unmount();
  });

  it.each(['Escape', 'a walk', 'measuring', 'a look through a camera'])(
    'when the window is deselected by %s',
    async () => {
      const { renderer, down } = await sliding();
      await renderer.update(hung(false));
      released();
      expect(down.target.releasePointerCapture).toHaveBeenCalledWith(1);
      await renderer.unmount();
    },
  );

  it('when the window is deleted and its panels go', async () => {
    const { renderer } = await sliding();
    await renderer.unmount();
    released();
  });

  it('when an undo changes the window under it', async () => {
    const { renderer } = await sliding();
    await renderer.update(hung(true, { ...south, values: { ...south.values } }));
    released();
    await renderer.unmount();
  });
});

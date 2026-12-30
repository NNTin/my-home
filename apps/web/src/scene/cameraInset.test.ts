import { EMEET_PIXY_CAMERA, fovAt, lensPose, REST_PTZ } from '@my-home/shared';
import { Group, Scene, Vector3, WebGLRenderTarget } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawnInset } from '../cameras/inset';
import { lensView } from '../cameras/look';
import { InsetPass, insetPixels, type InsetAim } from './cameraInset';

const PLACED = { position: [1.2, 0.93, -2.4] as const, rotationY: 0.3 };
const STAGE = { width: 1600, height: 900 };
const RECT = { left: 1264, top: 648, width: 320, height: 180 };

const aim = (over: Partial<InsetAim> = {}): InsetAim => ({
  id: 'souterrain-emeet-pixy-1',
  view: lensView(PLACED, REST_PTZ, EMEET_PIXY_CAMERA),
  rect: RECT,
  stage: STAGE,
  wanted: () => true,
  ...over,
});

function fakeRenderer(frame: WebGLRenderTarget, hidden?: Group) {
  let target: WebGLRenderTarget | null = null;
  const seen: {
    into: 'frame' | 'lens';
    depth: boolean;
    size: number[];
    viewport: number[];
    scissor: boolean;
    hiddenShown: boolean | undefined;
  }[] = [];
  const renderer = {
    autoClear: true,
    setRenderTarget: vi.fn((next: WebGLRenderTarget | null) => {
      target = next;
    }),
    setClearColor: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(() => {
      if (!target) return;
      seen.push({
        into: target === frame ? 'frame' : 'lens',
        depth: target.depthBuffer,
        size: [target.width, target.height],
        viewport: target.viewport.toArray(),
        scissor: target.scissorTest,
        hiddenShown: hidden?.visible,
      });
    }),
  };
  return { renderer, seen };
}

afterEach(() => drawnInset.set(undefined));

describe("the camera picture's pass", () => {
  it('maps the stage rectangle to the pixels of the frame, from its foot', () => {
    expect(insetPixels(RECT, STAGE, { width: 3200, height: 1800 })).toEqual({
      x: 2528,
      y: 144,
      width: 640,
      height: 360,
    });
  });

  it('draws the lens view with a depth buffer, copies it into its corner of the frame, then gives the frame back', () => {
    const frame = new WebGLRenderTarget(3200, 1800, { depthBuffer: false });
    const frustum = new Group();
    const pass = new InsetPass();
    pass.hideWhileDrawing(frustum);
    pass.aimAt(aim());
    const { renderer, seen } = fakeRenderer(frame, frustum);
    const scene = new Scene();
    expect(pass.draw(renderer, scene, frame)).toBe(true);
    expect(renderer.render).toHaveBeenCalledWith(scene, pass.camera);
    expect(seen).toEqual([
      {
        into: 'lens',
        depth: true,
        size: [640, 360],
        viewport: [0, 0, 640, 360],
        scissor: false,
        hiddenShown: false,
      },
      {
        into: 'frame',
        depth: false,
        size: [3200, 1800],
        viewport: [2528, 144, 640, 360],
        scissor: true,
        hiddenShown: false,
      },
    ]);
    expect(frame.viewport.toArray()).toEqual([0, 0, 3200, 1800]);
    expect(frame.scissorTest).toBe(false);
    expect(frustum.visible).toBe(true);
    expect(renderer.autoClear).toBe(true);
    const pose = lensPose(PLACED, REST_PTZ, EMEET_PIXY_CAMERA);
    pass.camera.position
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(pose.position[i] ?? NaN, 9));
    const forward = pass.camera.getWorldDirection(new Vector3()).toArray();
    forward.forEach((v, i) => expect(v).toBeCloseTo(pose.forward[i] ?? NaN, 9));
    expect(pass.camera.fov).toBeCloseTo(fovAt(1, EMEET_PIXY_CAMERA).vertical, 6);
    expect(pass.camera.near).toBe(0.02);
    expect(drawnInset.now()).toEqual({ id: 'souterrain-emeet-pixy-1', rect: RECT });
  });

  it('aims again only when the state, the place or the size changes', () => {
    const pass = new InsetPass();
    expect(pass.aimAt(aim())).toBe(true);
    expect(pass.aimAt(aim())).toBe(false);
    const turned = lensView(PLACED, { pan: 30, tilt: 0, zoom: 1.2 }, EMEET_PIXY_CAMERA);
    expect(pass.aimAt(aim({ view: turned }))).toBe(true);
    expect(pass.aimAt(aim({ view: turned, stage: { width: 1400, height: 900 } }))).toBe(true);
    expect(pass.aimAt(undefined)).toBe(true);
    expect(pass.aimAt(undefined)).toBe(false);
    expect(drawnInset.now()).toBeUndefined();
  });

  it('is skipped on the low tier and while nothing is aimed, and says so', () => {
    const frame = new WebGLRenderTarget(1600, 900);
    const pass = new InsetPass();
    const { renderer } = fakeRenderer(frame);
    expect(pass.draw(renderer, new Scene(), frame)).toBe(false);
    let fast = true;
    pass.aimAt(aim({ wanted: () => !fast }));
    expect(drawnInset.now()).toBeUndefined();
    expect(pass.draw(renderer, new Scene(), frame)).toBe(false);
    fast = false;
    expect(pass.draw(renderer, new Scene(), frame)).toBe(true);
    expect(drawnInset.now()?.rect).toEqual(RECT);
    fast = true;
    expect(pass.draw(renderer, new Scene(), frame)).toBe(false);
    expect(drawnInset.now()).toBeUndefined();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(pass.draws).toBe(1);
  });
});

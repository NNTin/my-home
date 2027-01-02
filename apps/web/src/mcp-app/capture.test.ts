import type { RootState } from '@react-three/fiber';
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FrameControl } from '../scene/Frame';
import { cameraOf, captureView } from './capture';

function picture(dataUrl = 'data:image/jpeg;base64,QUJD') {
  const camera = new PerspectiveCamera(20, 1.5, 0.1, 500);
  camera.position.set(10, 8, 6);
  camera.lookAt(2, 0, -3);
  const scene = new Scene();
  const marker = new Object3D();
  marker.userData.overlay = true;
  const hiddenMarker = new Object3D();
  hiddenMarker.userData.overlay = true;
  hiddenMarker.visible = false;
  const wall = new Object3D();
  scene.add(marker, hiddenMarker, wall);
  const calls: string[] = [];
  let ratio = 1.5;
  const drawn: { size: number[]; fov: number; at: number[]; overlays: boolean[] }[] = [];
  const sized = { width: 600, height: 400 };
  const gl = {
    getPixelRatio: () => ratio,
    setPixelRatio: (value: number) => {
      ratio = value;
      calls.push(`ratio ${value}`);
    },
    setSize: (width: number, height: number, style: boolean) => {
      Object.assign(sized, { width, height });
      calls.push(`size ${width}x${height} ${style}`);
    },
    domElement: { toDataURL: vi.fn(() => dataUrl) },
  };
  const frame = {
    idle: () => {
      calls.push('idle');
      return Promise.resolve();
    },
    drawNow: (tier: string) => {
      calls.push(`draw ${tier}`);
      drawn.push({
        size: [sized.width, sized.height],
        fov: camera.fov,
        at: camera.position.toArray(),
        overlays: [marker.visible, hiddenMarker.visible, wall.visible],
      });
    },
  } as unknown as Pick<FrameControl, 'idle' | 'drawNow'>;
  const state = {
    gl,
    scene,
    camera,
    size: { width: 600, height: 400 },
    controls: null,
    invalidate: () => {
      calls.push('invalidate');
      drawn.push({
        size: [sized.width, sized.height],
        fov: camera.fov,
        at: camera.position.toArray(),
        overlays: [marker.visible, hiddenMarker.visible, wall.visible],
      });
    },
  } as unknown as RootState;
  return { state, frame, camera, gl, calls, drawn, marker, hiddenMarker, ratio: () => ratio };
}

const SHOWN = {
  position: [10, 8, 6] as [number, number, number],
  target: [2, 0, -3] as [number, number, number],
  fov: 20,
};

describe("the view's capture", () => {
  it('waits for an idle GPU, draws once at the asked size without markers, reads the canvas, and puts the view back', async () => {
    const p = picture();
    const before = { at: p.camera.position.toArray(), turn: p.camera.quaternion.toArray() };
    const captured = await captureView(() => p.state, p.frame, { width: 768, height: 576 }, SHOWN);
    expect(captured).toEqual({
      mimeType: 'image/jpeg',
      data: 'QUJD',
      width: 768,
      height: 576,
      camera: SHOWN,
    });
    expect(p.gl.domElement.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.85);
    expect(p.drawn[0]).toMatchObject({ size: [768, 576], fov: 20, overlays: [false, false, true] });
    expect(p.calls).toEqual([
      'idle',
      'ratio 1',
      'size 768x576 false',
      'draw fast',
      'ratio 1.5',
      'size 600x400 false',
      'invalidate',
    ]);
    expect(p.drawn[1]).toMatchObject({ size: [600, 400], overlays: [true, false, true] });
    expect(p.camera.position.toArray()).toEqual(before.at);
    expect(p.camera.quaternion.toArray()).toEqual(before.turn);
    expect([p.camera.fov, p.camera.aspect]).toEqual([20, 1.5]);
    expect(p.ratio()).toBe(1.5);
  });

  it('reads the view and touches nothing until the GPU is idle', async () => {
    const p = picture();
    let idle: () => void = () => undefined;
    const frame: Pick<FrameControl, 'idle' | 'drawNow'> = {
      idle: () =>
        new Promise<void>((resolve) => {
          idle = () => resolve();
        }),
      drawNow: (tier) => p.frame.drawNow(tier),
    };
    const drawn = vi.fn(() => p.state);
    const captured = captureView(drawn, frame, { width: 640, height: 480 }, SHOWN);
    expect(drawn).not.toHaveBeenCalled();
    expect(p.calls).toEqual([]);
    idle();
    await captured;
    expect(p.calls[0]).toBe('ratio 1');
  });

  it('draws from the camera it is given, and comes back from it', async () => {
    const p = picture();
    const asked = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 1, 0] as [number, number, number],
      fov: 45,
    };
    const captured = await captureView(
      () => p.state,
      p.frame,
      { width: 640, height: 480, camera: asked },
      SHOWN,
    );
    expect(captured.camera).toEqual(asked);
    expect(p.drawn[0]).toMatchObject({ at: [1, 2, 3], fov: 45 });
    expect(p.drawn[1]).toMatchObject({ at: [10, 8, 6], fov: 20 });
    expect(p.camera.aspect).toBe(1.5);
  });

  it("sets the near plane for the camera it draws from, and puts the view's own back", async () => {
    const p = picture();
    p.camera.near = 12;
    const nears: number[] = [];
    const frame = {
      ...p.frame,
      drawNow: () => void nears.push(p.camera.near),
    } as typeof p.frame;
    await captureView(
      () => p.state,
      frame,
      { width: 640, height: 480 },
      SHOWN,
      ([x]) => x / 10,
    );
    expect(nears).toEqual([1]);
    expect(p.camera.near).toBe(12);
  });

  it('turns the orbit controls to the camera it draws from, so they do not turn it back, and returns them', async () => {
    const p = picture();
    const target = new Vector3(2, 0, -3);
    const aims: number[][] = [];
    const state = { ...p.state, controls: { target } } as unknown as RootState;
    const frame = {
      ...p.frame,
      drawNow: () => void aims.push(target.toArray()),
    } as typeof p.frame;
    const asked = {
      position: [1, 2, 3] as [number, number, number],
      target: [0, 1, 0] as [number, number, number],
      fov: 45,
    };
    await captureView(() => state, frame, { width: 640, height: 480, camera: asked }, SHOWN);
    expect(aims).toEqual([[0, 1, 0]]);
    expect(target.toArray()).toEqual([2, 0, -3]);
  });

  it('puts the view back and says so when the canvas gives no picture', async () => {
    const p = picture('data:,');
    await expect(
      captureView(() => p.state, p.frame, { width: 640, height: 480 }, SHOWN),
    ).rejects.toThrow('The canvas gave no picture');
    expect(p.calls.slice(-3)).toEqual(['ratio 1.5', 'size 600x400 false', 'invalidate']);
    expect(p.marker.visible).toBe(true);
    expect(p.hiddenMarker.visible).toBe(false);
  });

  it("reads the camera with the controls' target, or the framed centre without controls", () => {
    const p = picture();
    expect(cameraOf(p.state, [2, 0, -3])).toEqual({
      position: [10, 8, 6],
      target: [2, 0, -3],
      fov: 20,
    });
    const turned = {
      ...p.state,
      controls: { target: { x: 1, y: 2, z: 3 } },
    } as unknown as RootState;
    expect(cameraOf(turned, [2, 0, -3]).target).toEqual([1, 2, 3]);
  });
});

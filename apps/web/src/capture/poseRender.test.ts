import { Group, Mesh, OrthographicCamera, PerspectiveCamera, Scene, type Camera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { matchingVerticalFov } from '../photos/frustum';
import { RENDER_TIER, type ModelShot } from '../photos/modelRender';
import { CONTEXT_LOST, NO_CAMERA, NO_PICTURE, renderPose, type PoseDraw } from './poseRender';

const shot: ModelShot = {
  pose: { position: { x: 1.5, y: 0.4, z: -0.75 }, yaw: 0.6, pitch: -0.2, fovH: 1.1 },
  roll: 0.05,
  fovH: 1.1,
  aspect: 4 / 3,
  width: 1440,
  height: 1080,
};

interface Seen {
  tier: string;
  position: number[];
  rotation: number[];
  fov: number;
  aspect: number;
  shown: boolean[];
}

function stage({
  blob = new Blob(['jpeg'], { type: 'image/jpeg' }),
  lost = false,
  noContext = false,
}: { blob?: Blob | null; lost?: boolean; noContext?: boolean } = {}) {
  const scene = new Scene();
  const wall = new Mesh();
  const markers = new Group();
  markers.userData = { overlay: true };
  const figure = new Group();
  figure.userData = { figure: true };
  const unseen = new Group();
  unseen.userData = { overlay: true };
  unseen.visible = false;
  scene.add(wall, markers, figure, unseen);
  const shown = () => [wall.visible, markers.visible, figure.visible, unseen.visible];
  const camera = new PerspectiveCamera(70, 2, 0.05, 100);
  camera.position.set(9, 9, 9);
  camera.rotation.set(0.1, 0.2, 0, 'YXZ');
  const before = { quaternion: camera.quaternion.clone(), position: camera.position.clone() };
  const sizes: number[][] = [];
  const ratios: number[] = [];
  const invalidate = vi.fn();
  const seen: Seen[] = [];
  const draw = (using: Camera = camera): PoseDraw => ({
    state: () => ({
      gl: {
        getPixelRatio: () => 1.5,
        setPixelRatio: (ratio) => void ratios.push(ratio),
        setSize: (width, height) => void sizes.push([width, height]),
        getContext: () => ({ isContextLost: () => noContext }),
        domElement: { toBlob: (done) => done(blob) },
      },
      scene,
      camera: using,
      size: { width: 390, height: 780 },
      invalidate,
    }),
    frame: {
      idle: () => Promise.resolve(),
      drawNow(tier) {
        if (lost) throw new Error('context lost');
        seen.push({
          tier,
          position: camera.position.toArray(),
          rotation: [camera.rotation.x, camera.rotation.y, camera.rotation.z],
          fov: camera.fov,
          aspect: camera.aspect,
          shown: shown(),
        });
      },
    },
  });
  return { draw, camera, before, sizes, ratios, seen, invalidate, shown };
}

describe('the model rendered from a pose', () => {
  it('draws from the pose, with its roll, field of view and shape, at the fixed tier', async () => {
    const { draw, seen, sizes } = stage();
    const blob = await renderPose(draw(), shot);
    expect(blob.type).toBe('image/jpeg');
    expect(seen).toHaveLength(1);
    const [drawn] = seen;
    expect(drawn?.tier).toBe(RENDER_TIER);
    expect(drawn?.position).toEqual([1.5, 0.4, -0.75]);
    expect(drawn?.rotation[0]).toBeCloseTo(-0.2);
    expect(drawn?.rotation[1]).toBeCloseTo(0.6);
    expect(drawn?.rotation[2]).toBeCloseTo(0.05);
    expect(drawn?.aspect).toBeCloseTo(4 / 3);
    expect(drawn?.fov).toBeCloseTo((matchingVerticalFov(1.1, 4 / 3, 4 / 3) * 180) / Math.PI);
    const vertical = ((drawn?.fov ?? 0) * Math.PI) / 180;
    expect(2 * Math.atan(Math.tan(vertical / 2) * (4 / 3))).toBeCloseTo(1.1);
    expect(sizes[0]).toEqual([1440, 1080]);
  });

  it('waits for an idle GPU before it touches the view', async () => {
    const { draw, seen, sizes } = stage();
    const drawing = draw();
    let idle: () => void = () => undefined;
    const rendered = renderPose(
      {
        ...drawing,
        frame: {
          idle: () =>
            new Promise<void>((resolve) => {
              idle = () => resolve();
            }),
          drawNow: (tier) => drawing.frame.drawNow(tier),
        },
      },
      shot,
    );
    expect(sizes).toEqual([]);
    idle();
    await rendered;
    expect(seen).toHaveLength(1);
  });

  it('shows the model only: no markers, no tripods and no figure', async () => {
    const { draw, seen, shown } = stage();
    await renderPose(draw(), shot);
    expect(seen[0]?.shown).toEqual([true, false, false, false]);
    expect(shown()).toEqual([true, true, true, false]);
  });

  it.each([false, true])('gives the view back as it was (drawing fails: %s)', async (lost) => {
    const { draw, camera, before, sizes, ratios, invalidate, shown } = stage({ lost });
    const rendered = renderPose(draw(), shot);
    if (lost) await expect(rendered).rejects.toThrow('context lost');
    else await rendered;
    expect(camera.position.equals(before.position)).toBe(true);
    expect(camera.quaternion.equals(before.quaternion)).toBe(true);
    expect(camera.fov).toBe(70);
    expect(camera.aspect).toBe(2);
    expect(sizes.at(-1)).toEqual([390, 780]);
    expect(ratios).toEqual([1, 1.5]);
    expect(shown()).toEqual([true, true, true, false]);
    expect(invalidate).toHaveBeenCalled();
  });

  it('fails when the canvas gives no picture, or the view has no perspective camera', async () => {
    await expect(renderPose(stage({ blob: null }).draw(), shot)).rejects.toThrow(NO_PICTURE);
    const flat = stage();
    await expect(renderPose(flat.draw(new OrthographicCamera()), shot)).rejects.toThrow(NO_CAMERA);
    expect(flat.seen).toEqual([]);
  });

  it('draws nothing, and touches nothing, once the graphics context is lost', async () => {
    const gone = stage({ noContext: true });
    await expect(renderPose(gone.draw(), shot)).rejects.toThrow(CONTEXT_LOST);
    expect(gone.seen).toEqual([]);
    expect(gone.sizes).toEqual([]);
    expect(gone.shown()).toEqual([true, true, true, false]);
  });
});

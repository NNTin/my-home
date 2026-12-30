import {
  PerspectiveCamera,
  type Object3D,
  type Scene,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { LensView } from '../cameras/look';
import { drawnInset, type InsetRect, type StageSize } from '../cameras/inset';
import { verticalFov } from '../photos/frustum';

const FAR = 500;
const DEGREES = 180 / Math.PI;

export interface InsetAim {
  id: string;
  view: LensView;
  rect: InsetRect;
  stage: StageSize;
  wanted(): boolean;
}

type Renderer = Pick<WebGLRenderer, 'setRenderTarget' | 'clear' | 'render' | 'setClearColor'> & {
  autoClear: boolean;
};

export function insetPixels(
  rect: InsetRect,
  stage: StageSize,
  frame: { width: number; height: number },
) {
  const sx = frame.width / Math.max(stage.width, 1);
  const sy = frame.height / Math.max(stage.height, 1);
  const width = Math.round(rect.width * sx);
  const height = Math.round(rect.height * sy);
  return {
    x: Math.round(rect.left * sx),
    y: frame.height - Math.round(rect.top * sy) - height,
    width,
    height,
  };
}

export class InsetPass {
  readonly camera = new PerspectiveCamera();
  draws = 0;
  private aim: InsetAim | undefined;
  private key = '';
  private shown: string | undefined;
  private hidden: Object3D | undefined;

  aimAt(next: InsetAim | undefined): boolean {
    const key = next ? JSON.stringify([next.id, next.view, next.rect, next.stage]) : '';
    this.aim = next;
    if (key === this.key) return false;
    this.key = key;
    if (next) this.place(next);
    this.publish(next && next.wanted() ? next : undefined);
    return true;
  }

  hideWhileDrawing(object: Object3D | undefined) {
    this.hidden = object;
  }

  private place({ view, rect }: InsetAim) {
    const { camera } = this;
    const { x, y, z } = view.pose.position;
    camera.position.set(x, y, z);
    camera.rotation.set(view.pose.pitch, view.pose.yaw, view.roll, 'YXZ');
    camera.aspect = rect.width / rect.height;
    camera.fov = verticalFov(view.fovH, view.aspect) * DEGREES;
    camera.near = view.near;
    camera.far = FAR;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  private publish(aim: InsetAim | undefined) {
    const shown = aim && JSON.stringify([aim.id, aim.rect]);
    if (shown === this.shown) return;
    this.shown = shown;
    drawnInset.set(aim && { id: aim.id, rect: aim.rect });
  }

  draw(renderer: Renderer, scene: Scene, frame: WebGLRenderTarget): boolean {
    const { aim } = this;
    const wanted = aim !== undefined && aim.wanted();
    this.publish(wanted ? aim : undefined);
    if (!wanted) return false;
    const { x, y, width, height } = insetPixels(aim.rect, aim.stage, frame);
    const { autoClear } = renderer;
    const hidden = this.hidden?.visible === true ? this.hidden : undefined;
    if (hidden) hidden.visible = false;
    frame.viewport.set(x, y, width, height);
    frame.scissor.set(x, y, width, height);
    frame.scissorTest = true;
    try {
      renderer.setRenderTarget(frame);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.autoClear = false;
      renderer.render(scene, this.camera);
    } finally {
      renderer.autoClear = autoClear;
      frame.viewport.set(0, 0, frame.width, frame.height);
      frame.scissor.set(0, 0, frame.width, frame.height);
      frame.scissorTest = false;
      if (hidden) hidden.visible = true;
    }
    this.draws += 1;
    return true;
  }
}

export const cameraInset = new InsetPass();

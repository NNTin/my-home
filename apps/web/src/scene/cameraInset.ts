import {
  NoBlending,
  PerspectiveCamera,
  RawShaderMaterial,
  WebGLRenderTarget,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { Compilable } from './shaderWarmUp';
import type { LensView } from '../cameras/look';
import { drawnInset, type InsetRect, type StageSize } from '../cameras/inset';
import { verticalFov } from '../photos/frustum';
import { FULL_SCREEN_VERTEX, fullScreenTriangle } from './fullScreen';
import { SUM_FRAGMENT } from './still';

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
  private lens: WebGLRenderTarget | undefined;
  private readonly source: { value: Texture | null } = { value: null };
  private readonly copy = fullScreenTriangle(
    new RawShaderMaterial({
      name: 'my-home still sum',
      uniforms: { tDiffuse: this.source, weight: { value: 1 } },
      vertexShader: FULL_SCREEN_VERTEX,
      fragmentShader: SUM_FRAGMENT,
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );

  compilables(): Compilable[] {
    return [{ object: this.copy, camera: this.camera }];
  }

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
    const lens = this.lensTarget(width, height, frame);
    const { autoClear } = renderer;
    const hidden = this.hidden?.visible === true ? this.hidden : undefined;
    if (hidden) hidden.visible = false;
    try {
      renderer.setRenderTarget(lens);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.autoClear = false;
      renderer.render(scene, this.camera);
      frame.viewport.set(x, y, width, height);
      frame.scissor.set(x, y, width, height);
      frame.scissorTest = true;
      this.source.value = lens.texture;
      renderer.setRenderTarget(frame);
      renderer.render(this.copy, this.camera);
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

  private lensTarget(width: number, height: number, frame: WebGLRenderTarget) {
    const { type } = frame.texture;
    if (this.lens?.texture.type !== type) {
      this.lens?.dispose();
      this.lens = new WebGLRenderTarget(width, height, { type, depthBuffer: true });
    } else if (this.lens.width !== width || this.lens.height !== height) {
      this.lens.setSize(width, height);
    }
    return this.lens;
  }
}

export const cameraInset = new InsetPass();

import type { Camera, Object3D } from 'three';
import type { SceneLights } from '../lighting/sceneLights';
import { MOVING_GROWTH, viewInside, type SunInterior, type SunView } from '../lighting/sunShadow';

export interface SunViewer {
  lights: SceneLights;
  eye: boolean;
  interior?: SunInterior | undefined;
}

export const MOVING_REFITS = 4;

export class SunShadowFrames {
  private owed = false;
  private refits = 0;
  private gather = true;
  private viewer: SunViewer | undefined;

  follow(viewer: SunViewer) {
    if (viewer.lights !== this.viewer?.lights) this.gather = true;
    this.viewer = viewer;
  }

  castersChanged() {
    this.gather = true;
  }

  owe() {
    this.owed = true;
  }

  private view(camera: Camera, { eye, interior }: SunViewer): SunView {
    camera.updateMatrixWorld();
    return { camera, interior: viewInside(interior, eye, camera.position) };
  }

  owesSettle(camera: Camera): boolean {
    const viewer = this.viewer;
    if (!viewer || viewer.lights.sunShadowFits(this.view(camera, viewer))) return false;
    this.owed = true;
    return true;
  }

  draw(scene: Object3D, camera: Camera, moving: boolean) {
    const viewer = this.viewer;
    if (!viewer) return;
    const { lights } = viewer;
    const view = this.view(camera, viewer);
    const owed = this.owed;
    this.owed = false;
    if (!moving) this.refits = 0;
    if (this.gather) {
      this.gather = false;
      lights.gatherSunShadow(scene);
      lights.fitSunShadow(view, true, owed || !moving ? 0 : MOVING_GROWTH);
    } else if (owed) lights.fitSunShadow(view);
    else if (!lights.sunShadowCovers(view)) {
      if (!moving) return lights.fitSunShadow(view);
      this.refits += 1;
      lights.fitSunShadow(this.refits <= MOVING_REFITS ? view : undefined, false, MOVING_GROWTH);
    }
  }
}

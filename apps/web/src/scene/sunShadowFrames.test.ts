import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { graphicsDefaults } from '../graphics/settings';
import { rigFor } from '../lighting/rig';
import { lightOptions, SceneLights } from '../lighting/sceneLights';
import { SunShadowFrames } from './sunShadowFrames';

function garden() {
  const root = new Group();
  for (const [x, z] of [
    [0, 0],
    [8, 8],
    [-8, 6],
  ] as const) {
    const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
    mesh.position.set(x, 1, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}

function cameraAt(position: Vec3, at: Vec3) {
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 200);
  camera.position.set(...position);
  camera.lookAt(...at);
  camera.updateMatrixWorld();
  return camera;
}

function newLights() {
  const lights = new SceneLights(lightOptions(graphicsDefaults(false)));
  lights.setRig(rigFor({ kind: 'free' }));
  return lights;
}

function frames() {
  const lights = newLights();
  const sun = new SunShadowFrames();
  sun.follow({ lights, eye: false });
  return { lights, sun, scene: garden() };
}

const NEAR = cameraAt([0, 3, 4], [0, 0, 0]);

describe('the sun’s shadow, frame by frame', () => {
  it('gathers on the first frame, over everything while the view moves and to the view at rest', () => {
    const moving = frames();
    moving.sun.draw(moving.scene, NEAR, true);
    expect(moving.lights.sunShadowKind).toBe('whole');
    expect(moving.lights.sun.shadow.needsUpdate).toBe(true);
    const still = frames();
    still.sun.draw(still.scene, NEAR, false);
    expect(still.lights.sunShadowKind).toBe('view');
    expect(still.lights.sun.shadow.needsUpdate).toBe(true);
  });

  it('draws the map again only for a gather, an owed fit, or a view that leaves it', () => {
    const { lights, sun, scene } = frames();
    sun.draw(scene, NEAR, false);
    lights.sun.shadow.needsUpdate = false;
    sun.draw(scene, NEAR, true);
    expect(lights.sun.shadow.needsUpdate).toBe(false);
    sun.draw(scene, cameraAt([0, 3, 4], [8, 0, 8]), true);
    expect(lights.sunShadowKind).toBe('whole');
    expect(lights.sun.shadow.needsUpdate).toBe(true);
    lights.sun.shadow.needsUpdate = false;
    sun.draw(scene, cameraAt([0, 3, 4], [-8, 0, 6]), true);
    expect(lights.sun.shadow.needsUpdate).toBe(false);
    sun.owe();
    sun.draw(scene, NEAR, true);
    expect(lights.sunShadowKind).toBe('view');
    expect(lights.sun.shadow.needsUpdate).toBe(true);
  });

  it('owes a settling view one frame only while its fit is not the view’s', () => {
    const { lights, sun, scene } = frames();
    sun.draw(scene, NEAR, true);
    expect(sun.owesSettle(NEAR)).toBe(true);
    sun.draw(scene, NEAR, false);
    expect(lights.sunShadowKind).toBe('view');
    expect(sun.owesSettle(NEAR)).toBe(false);
  });

  it('gathers again for new lights and after the casters changed', () => {
    const { sun, scene } = frames();
    sun.draw(scene, NEAR, false);
    const other = newLights();
    sun.follow({ lights: other, eye: false });
    sun.draw(scene, NEAR, false);
    expect(other.sunShadowKind).toBe('view');
    other.sun.shadow.needsUpdate = false;
    sun.castersChanged();
    sun.draw(scene, NEAR, false);
    expect(other.sun.shadow.needsUpdate).toBe(true);
  });

  it('does nothing before it follows the lights', () => {
    const sun = new SunShadowFrames();
    expect(sun.owesSettle(NEAR)).toBe(false);
    sun.draw(garden(), NEAR, false);
    expect(sun.owesSettle(NEAR)).toBe(false);
  });
});

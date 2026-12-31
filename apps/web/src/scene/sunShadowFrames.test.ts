import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { graphicsDefaults } from '../graphics/settings';
import { rigFor } from '../lighting/rig';
import { lightOptions, SceneLights } from '../lighting/sceneLights';
import { MOVING_REFITS, SunShadowFrames } from './sunShadowFrames';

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
  const side = (lights: SceneLights) => {
    const { left, right, top, bottom } = lights.sun.shadow.camera;
    return Math.max(right - left, top - bottom);
  };

  it('gathers on the first frame, to the view grown for walking while it moves and to the view at rest', () => {
    const moving = frames();
    moving.sun.draw(moving.scene, NEAR, true);
    expect(moving.lights.sunShadowKind).toBe('view');
    expect(moving.lights.sun.shadow.needsUpdate).toBe(true);
    const still = frames();
    still.sun.draw(still.scene, NEAR, false);
    expect(still.lights.sunShadowKind).toBe('view');
    expect(still.lights.sun.shadow.needsUpdate).toBe(true);
    expect(side(moving.lights)).toBeGreaterThan(side(still.lights));
    const whole = newLights();
    whole.gatherSunShadow(garden());
    whole.fitSunShadow(undefined);
    expect(side(moving.lights)).toBeLessThan(side(whole));
  });

  it('draws the map again only for a gather, an owed fit, or a view that leaves it', () => {
    const { lights, sun, scene } = frames();
    sun.draw(scene, NEAR, false);
    lights.sun.shadow.needsUpdate = false;
    sun.draw(scene, NEAR, true);
    expect(lights.sun.shadow.needsUpdate).toBe(false);
    const rest = side(lights);
    sun.draw(scene, cameraAt([0, 3, 4], [8, 0, 8]), true);
    expect(lights.sunShadowKind).toBe('view');
    expect(lights.sun.shadow.needsUpdate).toBe(true);
    lights.sun.shadow.needsUpdate = false;
    sun.draw(scene, cameraAt([0, 3, 4], [8.2, 0, 8]), true);
    expect(lights.sun.shadow.needsUpdate).toBe(false);
    sun.owe();
    sun.draw(scene, NEAR, true);
    expect(lights.sunShadowKind).toBe('view');
    expect(lights.sun.shadow.needsUpdate).toBe(true);
    expect(side(lights)).toBeCloseTo(rest, 9);
  });

  it(`covers everything after ${MOVING_REFITS} refits in one move, and starts counting again at rest`, () => {
    const { lights, sun, scene } = frames();
    sun.draw(scene, NEAR, false);
    const looks: Vec3[] = [
      [8, 0, 8],
      [-8, 0, 6],
      [0, 0, -12],
      [12, 0, 0],
      [-12, 0, -12],
    ];
    looks.forEach((at, index) => {
      sun.draw(scene, cameraAt([0, 3, 4], at), true);
      expect(lights.sunShadowKind).toBe(index < MOVING_REFITS ? 'view' : 'whole');
    });
    expect(sun.owesSettle(NEAR)).toBe(true);
    sun.draw(scene, NEAR, false);
    expect(lights.sunShadowKind).toBe('view');
    sun.draw(scene, cameraAt([0, 3, 4], [8, 0, 8]), true);
    expect(lights.sunShadowKind).toBe('view');
  });

  it('refits a still view that leaves the map to that view, not over everything', () => {
    const { lights, sun, scene } = frames();
    sun.draw(scene, NEAR, false);
    const rest = frames();
    rest.sun.draw(rest.scene, cameraAt([0, 3, 4], [8, 0, 8]), false);
    sun.draw(scene, cameraAt([0, 3, 4], [8, 0, 8]), false);
    expect(lights.sunShadowKind).toBe('view');
    expect(side(lights)).toBeCloseTo(side(rest.lights), 9);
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

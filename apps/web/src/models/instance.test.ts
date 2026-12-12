import type { Object3D, SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { testModel } from '../test/models';
import { createInstance } from './instance';

const poseOf = (root: Object3D, name: string) => {
  const found = root.getObjectByName(`pose_${name}`) as SkinnedMesh | undefined;
  if (!found) throw new Error(`no pose ${name}`);
  return found;
};
const bodyTurn = (root: Object3D) => root.getObjectByName('rig_stand_body')?.quaternion.x ?? 0;

describe('an instance of a model', () => {
  it('shares the geometry and the material of its model, and has a skeleton of its own', () => {
    const model = testModel();
    const [a, b] = [createInstance(model), createInstance(model)];
    for (const name of ['stand', 'sit']) {
      expect(poseOf(a.root, name).geometry).toBe(poseOf(b.root, name).geometry);
      expect(poseOf(a.root, name).material).toBe(model.material);
      expect(poseOf(b.root, name).material).toBe(model.material);
      expect(poseOf(a.root, name).skeleton).not.toBe(poseOf(b.root, name).skeleton);
      expect(poseOf(a.root, name).skeleton.bones[0]).not.toBe(
        poseOf(b.root, name).skeleton.bones[0],
      );
    }
    expect(a.root).not.toBe(model.scene);
  });

  it('shows the pose of its state and nothing else', () => {
    const instance = createInstance(testModel());
    instance.set('sit', 0);
    expect(poseOf(instance.root, 'sit').visible).toBe(true);
    expect(poseOf(instance.root, 'stand').visible).toBe(false);
    expect(instance.animated).toBe(false);
    instance.set('walk', 0.5);
    expect(poseOf(instance.root, 'stand').visible).toBe(true);
    expect(poseOf(instance.root, 'sit').visible).toBe(false);
    expect(instance.playing).toEqual({ pose: 'stand', clip: 'walk' });
  });

  it('plays the clip of its state at the speed of the ground, and only its own', () => {
    const model = testModel();
    const [walker, sitter] = [createInstance(model), createInstance(model)];
    walker.set('walk', 0.5);
    sitter.set('sit', 0);
    walker.advance(0.5);
    sitter.advance(0.5);
    expect(bodyTurn(walker.root)).toBeCloseTo(Math.sin(0.3), 3);
    expect(bodyTurn(sitter.root)).toBe(0);

    const slow = createInstance(model);
    slow.set('walk', 0.25);
    slow.advance(0.5);
    expect(bodyTurn(slow.root)).toBeCloseTo(Math.sin(0.15), 3);
  });

  it('fades from one clip of a pose to the next, and stands still in a pose without a clip', () => {
    const instance = createInstance(testModel());
    instance.set('walk', 0.5);
    instance.advance(0.5);
    instance.set('idle', 0);
    instance.advance(0.1);
    const fading = bodyTurn(instance.root);
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(Math.sin(0.3));
    instance.advance(0.9);
    expect(bodyTurn(instance.root)).toBeCloseTo(Math.sin(0.1), 2);
    instance.set('sit', 0);
    instance.advance(1);
    expect(instance.animated).toBe(false);
    instance.dispose();
  });
});

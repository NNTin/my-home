import { Bone, type Object3D, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { testModel } from '../test/models';
import { createInstance } from './instance';

const poseOf = (root: Object3D, name: string) => {
  const found = root.getObjectByName(`pose_${name}`) as SkinnedMesh | undefined;
  if (!found) throw new Error(`no pose ${name}`);
  return found;
};
const bodyTurn = (root: Object3D) => root.getObjectByName('rig_stand_body')?.quaternion.x ?? 0;

const walking = (distance: number) =>
  ({ state: 'walk', distance, progress: 0, speed: 0.7 }) as const;
const sitting = { state: 'sit', progress: 1, distance: 0, speed: 0 } as const;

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

  it('scrubs a loop in both directions independently of elapsed time and stride', () => {
    const actor = createInstance(testModel());
    actor.seek('walk', 0.5);
    actor.advance(0);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.3));
    actor.advance(0.4);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.3));
    actor.seek('idle', 0.5);
    actor.advance(0);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.1));
    actor.seek('idle', 0);
    actor.advance(0);
    expect(bodyTurn(actor.root)).toBeCloseTo(0);
    actor.dispose();
  });

  it('leans into a stroke without accumulating rotation or moving the other cat', () => {
    const model = testModel();
    const head = new Bone();
    head.name = 'rig_stand_head';
    model.scene.add(head);
    const a = createInstance(model);
    const b = createInstance(model);
    const looking = (actor: typeof a) => actor.root.getObjectByName(head.name)?.quaternion.x ?? 0;
    a.set({ ...sitting, reaction: { lean: 1, ear: 1, side: 0.3 } });
    a.advance(0.1);
    const leaned = looking(a);
    expect(leaned).toBeGreaterThan(0.1);
    for (let i = 0; i < 30; i++) a.advance(0.02);
    expect(looking(a)).toBeCloseTo(leaned, 6);
    expect(looking(b)).toBe(0);
    a.set(sitting);
    a.advance(0.01);
    expect(looking(a)).toBe(0);
  });

  it('shows the pose of its state and nothing else', () => {
    const instance = createInstance(testModel());
    instance.set(sitting);
    expect(poseOf(instance.root, 'sit').visible).toBe(true);
    expect(poseOf(instance.root, 'stand').visible).toBe(false);
    expect(instance.animated).toBe(false);
    instance.set(walking(0.25));
    expect(poseOf(instance.root, 'stand').visible).toBe(true);
    expect(poseOf(instance.root, 'sit').visible).toBe(false);
    expect(instance.playing).toEqual({ pose: 'stand', clip: 'walk' });
  });

  it('plays the clip of its state by the distance covered, and only its own', () => {
    const model = testModel();
    const [walker, sitter] = [createInstance(model), createInstance(model)];
    walker.set(walking(0.25));
    sitter.set(sitting);
    walker.advance(1.7);
    sitter.advance(0.5);
    expect(bodyTurn(walker.root)).toBeCloseTo(Math.sin(0.3), 3);
    expect(bodyTurn(sitter.root)).toBe(0);

    const slow = createInstance(model);
    slow.set(walking(0.125));
    slow.advance(0.016);
    expect(bodyTurn(slow.root)).toBeCloseTo(Math.sin(0.15), 3);
  });

  it('samples the resting frame at load and reverses the same clip to stand up', () => {
    const model = testModel();
    const clip = model.clips.find((action) => action.name === 'walk')?.clone();
    if (!clip) throw new Error('test walk missing');
    clip.name = 'sit';
    clip.duration = 0.5;
    const row = {
      ...model.row,
      states: { ...model.row.states, sit: { pose: 'stand', clip: 'sit' } },
      clips: { ...model.row.clips, sit: { pose: 'stand', seconds: 0.5, loop: false } },
    };
    const actor = createInstance({ ...model, row, clips: [...model.clips, clip] });
    actor.set(sitting);
    actor.advance(0);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.3), 3);
    actor.set({ ...sitting, progress: 0.5 });
    actor.advance(2);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.15), 3);
    actor.set({ ...sitting, progress: 0.25 });
    actor.advance(0.01);
    expect(bodyTurn(actor.root)).toBeCloseTo(Math.sin(0.075), 3);
    actor.dispose();
  });

  it('fades from one clip of a pose to the next, and stands still in a pose without a clip', () => {
    const instance = createInstance(testModel());
    instance.set(walking(0.25));
    instance.advance(0.5);
    instance.set({ state: 'idle', distance: 0, speed: 0, progress: 0 });
    instance.advance(0.1);
    const fading = bodyTurn(instance.root);
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(Math.sin(0.3));
    instance.advance(0.9);
    expect(bodyTurn(instance.root)).toBeCloseTo(Math.sin(0.1), 2);
    instance.set(sitting);
    instance.advance(1);
    expect(instance.animated).toBe(false);
    instance.dispose();
  });
});

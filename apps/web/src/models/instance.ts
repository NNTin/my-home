import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  Mesh,
  type AnimationAction,
  type AnimationClip,
  type Material,
  SkinnedMesh,
  type Texture,
  type Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { drawFarWhenSmall } from '../graphics/farDetail';
import type { ModelRow } from './assets';
import { CROSS_FADE_SECONDS, playingFor, clipTime, type Motion, type Playing } from './clips';

export const POSE_PREFIX = 'pose_';

export interface LoadedModel {
  row: ModelRow;
  scene: Object3D;
  clips: readonly AnimationClip[];
  material: Material;
  texture?: Texture | undefined;
}

export interface ModelInstance {
  readonly root: Object3D;
  readonly animated: boolean;
  readonly playing: Playing;
  set(motion: Motion): void;
  seek(clip: string, progress: number, reaction?: Motion['reaction']): void;
  advance(seconds: number): void;
  dispose(): void;
}

export function createInstance(loaded: LoadedModel): ModelInstance {
  const root = clone(loaded.scene);
  const poses = new Map<string, Object3D>();
  root.traverse((object) => {
    if (object instanceof Mesh) {
      object.material = loaded.material;
      drawFarWhenSmall(object);
    }
    if (object.name.startsWith(POSE_PREFIX))
      poses.set(object.name.slice(POSE_PREFIX.length), object);
  });
  const mixer = new AnimationMixer(root);
  const actions = new Map<string, AnimationAction>();
  for (const clip of loaded.clips) {
    const action = mixer.clipAction(clip);
    const loop = loaded.row.clips[clip.name]?.loop ?? true;
    action.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
    action.clampWhenFinished = !loop;
    actions.set(clip.name, action);
  }
  let playing: Playing = { pose: '', clip: undefined };

  const eyes = poses.get('stand');
  const blink = eyes instanceof SkinnedMesh ? eyes.morphTargetDictionary?.blink : undefined;
  const head = root.getObjectByName('rig_stand_head');
  const left = root.getObjectByName('rig_stand_leftEar');
  const right = root.getObjectByName('rig_stand_rightEar');
  const tail = root.getObjectByName('rig_stand_tail3');
  const bones = [head, left, right, tail].flatMap((bone) =>
    bone ? [{ bone, base: bone.quaternion.clone() }] : [],
  );
  let reaction: Motion['reaction'];
  let applied = false;
  const restore = () => {
    if (!applied) return;
    for (const { bone, base } of bones) bone.quaternion.copy(base);
    applied = false;
  };

  const setEyes = (clip: string | undefined, progress: number) => {
    if (eyes instanceof SkinnedMesh && eyes.morphTargetInfluences && blink !== undefined) {
      const closed = clip === 'groom' ? 0.8 * Math.sin(Math.PI * progress) ** 4 : 0;
      eyes.morphTargetInfluences[blink] = Math.max(closed, reaction?.lean ?? 0);
    }
  };

  const show = (pose: string) => {
    for (const [name, object] of poses) object.visible = name === pose;
  };

  return {
    root,
    get animated() {
      return playing.clip !== undefined;
    },
    get playing() {
      return playing;
    },
    set(motion) {
      restore();
      reaction = motion.reaction;
      setEyes(motion.clip, motion.progress);
      const next = playingFor(loaded.row, motion.state);
      if (motion.clip && actions.has(motion.clip)) next.clip = motion.clip;
      if (motion.state === 'walk' && motion.speed === 0 && actions.has('turn')) next.clip = 'turn';
      const action = next.clip === undefined ? undefined : actions.get(next.clip);
      if (next.pose !== playing.pose || next.clip !== playing.clip) {
        const before = playing.clip === undefined ? undefined : actions.get(playing.clip);
        if (next.pose !== playing.pose || !action) {
          mixer.stopAllAction();
          show(next.pose);
          action?.reset().play();
        } else {
          action.reset().play();
          if (before) before.crossFadeTo(action, CROSS_FADE_SECONDS, false);
        }
        playing = { pose: next.pose, clip: action ? next.clip : undefined };
      }
      const clip = next.clip && loaded.row.clips[next.clip];
      if (!action || !clip) return;
      const at = clipTime(clip, motion);
      if (at !== undefined) {
        action.paused = true;
        action.time = Math.min(action.getClip().duration, at);
      }
    },
    seek(clip, progress, touch) {
      const action = actions.get(clip);
      const info = loaded.row.clips[clip];
      if (!action || !info) return;
      restore();
      reaction = touch;
      setEyes(clip, progress);
      if (playing.clip !== clip) {
        mixer.stopAllAction();
        show(info.pose);
        action.reset().play();
        playing = { pose: info.pose, clip };
      }
      action.paused = true;
      action.time = action.getClip().duration * progress;
    },
    advance(seconds) {
      restore();
      if (playing.clip !== undefined) mixer.update(seconds);
      if (!reaction || (!reaction.lean && !reaction.ear)) return;
      for (const { bone, base } of bones) base.copy(bone.quaternion);
      applied = true;
      const { lean, side } = reaction;
      head?.rotateX(0.35 * lean);
      head?.rotateZ(-0.25 * lean * side);
      head?.rotateY(-0.18 * lean * side);
      left?.rotateZ(0.155 * reaction.ear * (1 - side));
      right?.rotateZ(-0.155 * reaction.ear * (1 + side));
      tail?.rotateY(0.24 * lean);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}

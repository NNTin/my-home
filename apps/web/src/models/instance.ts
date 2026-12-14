import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type Material,
  type Texture,
  type Object3D,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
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
  advance(seconds: number): void;
  dispose(): void;
}

export function createInstance(loaded: LoadedModel): ModelInstance {
  const root = clone(loaded.scene);
  const poses = new Map<string, Object3D>();
  root.traverse((object) => {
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
      const next = playingFor(loaded.row, motion.state);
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
    advance(seconds) {
      if (playing.clip !== undefined) mixer.update(seconds);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}

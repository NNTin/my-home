import { createScope } from '../scope/scope';
import { publisher } from '../published/states';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import {
  advance,
  combineInputs,
  inputFromKeys,
  inputFromPad,
  look,
  NO_INPUT,
  stride,
  type Figure,
  type WalkInput,
} from './figure';
import { easeAngle, type FollowTarget } from './orientation';
import { chordOf, type ActionId } from '../keys/actions';
import { boundAction, heldAction } from '../keys/bindings';
import type { WalkWorld } from './world';

export interface Walk {
  figureRef: RefObject<Figure>;
  levelId: string | undefined;
  published(): Figure;
  subscribe(listener: () => void): () => void;
  setPad(x: number, y: number): void;
  lookBy(dYaw: number, dPitch: number): void;
  nudge(forward: number, right: number): void;
  setYaw(yaw: number): void;
  place(figure: Figure): void;
  setFollow(target: FollowTarget | undefined): void;
  setSensorMode(on: boolean): void;
}

export function useFigure(walk: Pick<Walk, 'published' | 'subscribe'>): Figure {
  return useSyncExternalStore(walk.subscribe, walk.published);
}

const MAX_FRAME_SECONDS = 0.25;
const PUBLISH_INTERVAL_MS = 100;
const AXIS_KEY: Partial<Record<ActionId, string>> = {
  forward: 'w',
  back: 's',
  'strafe-left': 'a',
  'strafe-right': 'd',
  'turn-left': 'q',
  'turn-right': 'e',
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function useWalk(world: WalkWorld, start: Figure, active: boolean): Walk {
  const figureRef = useRef(start);
  const [levelId, setLevelId] = useState(start.levelId);
  const announced = useRef(start);
  const listeners = useRef(new Set<() => void>());
  const worldRef = useRef(world);
  const pad = useRef<WalkInput>(NO_INPUT);
  const keys = useRef(new Set<string>());
  const tapped = useRef(new Set<string>());
  const padXY = useRef<[number, number]>([0, 0]);
  const follow = useRef<FollowTarget | undefined>(undefined);
  const easing = useRef({ yaw: false, pitch: false });
  const sensorMode = useRef(false);
  const sidesteps = () => sensorMode.current || follow.current?.yaw !== undefined;
  useEffect(() => {
    worldRef.current = world;
  }, [world]);

  useEffect(() => {
    if (!active) return;
    const scope = createScope();
    let last = performance.now();
    let published = figureRef.current;
    let publishedAt = 0;
    let seen: Figure | undefined;
    const figureState = publisher('figure');
    scope.onEnd(() => figureState.clear());
    const tick = (now: number) => {
      const dt = Math.min(MAX_FRAME_SECONDS, Math.max(0, (now - last) / 1000));
      last = now;
      const held = new Set([...keys.current, ...tapped.current]);
      tapped.current.clear();
      const target = follow.current;
      const keysInput = inputFromKeys(held);
      const turning = target?.yaw !== undefined || sensorMode.current;
      const input = combineInputs(pad.current, turning ? { ...keysInput, turn: 0 } : keysInput);
      let next = advance(worldRef.current, figureRef.current, input, dt);
      if (target) {
        const ease = (axis: 'yaw' | 'pitch') => {
          const to = target[axis];
          if (to === undefined) {
            easing.current[axis] = false;
            return next[axis];
          }
          const eased = easeAngle(next[axis], to, dt, easing.current[axis]);
          easing.current[axis] = eased.moving;
          return eased.value;
        };
        const yaw = ease('yaw');
        const pitch = ease('pitch');
        if (yaw !== next.yaw || pitch !== next.pitch) next = { ...next, yaw, pitch };
      }
      figureRef.current = next;
      let announcedNow = false;
      if (figureRef.current !== published && now - publishedAt >= PUBLISH_INTERVAL_MS) {
        published = figureRef.current;
        publishedAt = now;
        announced.current = published;
        announcedNow = true;
        setLevelId(published.levelId);
        for (const listener of listeners.current) listener();
      }
      const still = next === seen && published === next && !announcedNow;
      seen = next;
      figureState.set(still ? 'still' : 'moving');
      scope.frame(tick);
    };
    scope.frame(tick);

    const pressed = new Map<string, string>();
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return;
      if (isTyping(e.composedPath?.()[0] ?? e.target)) return;
      const chord = chordOf(e);
      let action = chord && heldAction(chord);
      if (!action && chord?.startsWith('Shift+') && !boundAction(chord, 'walk')) {
        action = heldAction(chord.slice('Shift+'.length));
      }
      const axis = action && AXIS_KEY[action];
      if (!axis) return;
      pressed.set(e.key.toLowerCase(), axis);
      keys.current.add(axis);
      tapped.current.add(axis);
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const axis = pressed.get(e.key.toLowerCase());
      pressed.delete(e.key.toLowerCase());
      if (axis && ![...pressed.values()].includes(axis)) keys.current.delete(axis);
    };
    const release = () => {
      pressed.clear();
      keys.current.clear();
      pad.current = NO_INPUT;
    };
    const hidden = () => document.hidden && release();
    const field = (e: FocusEvent) => isTyping(e.target) && release();
    scope.listen(window, 'keydown', down);
    scope.listen(window, 'keyup', up);
    scope.listen(window, 'blur', release);
    scope.listen(window, 'focusin', field);
    scope.listen(document, 'visibilitychange', hidden);
    scope.onEnd(release);
    return () => scope.end();
  }, [active]);

  const setPad = useCallback((x: number, y: number) => {
    padXY.current = [x, y];
    pad.current = inputFromPad(x, y, sidesteps());
  }, []);
  const setFollow = useCallback((target: FollowTarget | undefined) => {
    const before = sidesteps();
    if (target?.yaw !== undefined && follow.current?.yaw === undefined) easing.current.yaw = true;
    if (target?.pitch !== undefined && follow.current?.pitch === undefined) {
      easing.current.pitch = true;
    }
    follow.current = target;
    if (sidesteps() !== before) pad.current = inputFromPad(...padXY.current, sidesteps());
  }, []);
  const setSensorMode = useCallback((on: boolean) => {
    sensorMode.current = on;
    pad.current = inputFromPad(...padXY.current, sidesteps());
  }, []);
  const lookBy = useCallback((dYaw: number, dPitch: number) => {
    figureRef.current = look(figureRef.current, dYaw, dPitch);
  }, []);
  const nudge = useCallback((forward: number, right: number) => {
    figureRef.current = stride(worldRef.current, figureRef.current, forward, right);
  }, []);
  const setYaw = useCallback((yaw: number) => {
    figureRef.current = look({ ...figureRef.current, yaw }, 0, 0);
  }, []);

  const subscribe = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);
  const published = useCallback(() => announced.current, []);

  const place = useCallback((figure: Figure) => {
    figureRef.current = figure;
  }, []);

  return {
    figureRef,
    levelId,
    published,
    subscribe,
    setPad,
    lookBy,
    nudge,
    setYaw,
    place,
    setFollow,
    setSensorMode,
  };
}

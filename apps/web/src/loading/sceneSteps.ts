const PREFIX = 'scene:';

export type SceneStep = 'house' | 'shell' | 'furniture' | 'walk' | 'collisions';

export interface StepCost {
  runs: number;
  ms: number;
}

export type SceneSteps = Partial<Record<SceneStep, StepCost>>;

export const SCENE_STEPS: readonly SceneStep[] = [
  'house',
  'furniture',
  'shell',
  'walk',
  'collisions',
];

let steps: SceneSteps = {};

export function measured<T>(step: SceneStep, run: () => T): T {
  const start = performance.now();
  try {
    return run();
  } finally {
    const end = performance.now();
    const cost = (steps[step] ??= { runs: 0, ms: 0 });
    cost.runs += 1;
    cost.ms += end - start;
    performance.measure(`${PREFIX}${step}`, { start, end });
  }
}

export const sceneSteps = (): SceneSteps => structuredClone(steps);

export const forgetSceneSteps = () => {
  steps = {};
};

const PREFIX = 'scene:';

export type SceneStep = 'house' | 'shell' | 'furniture' | 'walk' | 'collisions';

export function measured<T>(step: SceneStep, run: () => T): T {
  const start = performance.now();
  try {
    return run();
  } finally {
    performance.measure(`${PREFIX}${step}`, { start, end: performance.now() });
  }
}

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

export function sceneSteps(): SceneSteps {
  const steps: Partial<Record<string, StepCost>> = {};
  for (const entry of performance.getEntriesByType('measure')) {
    if (!entry.name.startsWith(PREFIX)) continue;
    const step = (steps[entry.name.slice(PREFIX.length)] ??= { runs: 0, ms: 0 });
    step.runs += 1;
    step.ms += entry.duration;
  }
  return steps;
}

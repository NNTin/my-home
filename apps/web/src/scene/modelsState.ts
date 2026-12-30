import { publisher } from '../published/states';

export type ModelsState = 'loading' | 'ready' | 'failed';

const sources = new Map<object, ModelsState>();
const shared = publisher('models');

function publishAll() {
  const states = [...sources.values()];
  if (!states.length) return shared.clear();
  shared.set(
    states.includes('loading') ? 'loading' : states.includes('failed') ? 'failed' : 'ready',
  );
}

export function modelsSource() {
  const me = {};
  return {
    set(state: ModelsState) {
      sources.set(me, state);
      publishAll();
    },
    clear() {
      if (!sources.delete(me)) return;
      publishAll();
    },
  };
}

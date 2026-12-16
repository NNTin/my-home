export type Phase = 'floor' | 'fix' | 'searching' | 'located';

export interface PromptState {
  phase: Phase;
  walking: string | null;
  turnedDeg: number;
  turnDeg: number;
  points: number;
  attempts: number;
  quiet: boolean;
}

const LOCATED =
  'Located. Walk through the rooms and outside; on a room corner, doorway or building corner, aim the centre at it on the floor and tap I am here.';

export function locatePrompt(state: PromptState): string {
  if (state.phase === 'floor') return 'Point the phone at the floor';
  if (state.walking !== null) return state.walking;
  if (state.phase === 'fix') {
    const attempt = state.attempts > 1 ? `, attempt ${state.attempts}` : '';
    return `Turn around slowly, all the way, looking at the walls (${Math.round(state.turnedDeg)}° of ${Math.round(state.turnDeg)}°, ${state.points} points)${attempt}`;
  }
  if (state.phase === 'searching') return 'Finding you in the model…';
  return state.quiet ? 'Located' : LOCATED;
}

export function locatePanel(overlay: HTMLElement, quiet: boolean) {
  const panel = document.createElement('div');
  panel.className = 'android-hands';
  const prompt = document.createElement('p');
  const status = document.createElement('p');
  const row = document.createElement('div');
  row.className = 'android-hands-actions';
  panel.append(prompt, ...(quiet ? [] : [status]), row);
  const reticle = document.createElement('div');
  reticle.className = 'android-locate-reticle';
  overlay.append(...(quiet ? [] : [reticle]), panel);
  panel.addEventListener('beforexrselect', (event) => event.preventDefault());
  return {
    prompt,
    status,
    row,
    tools: quiet ? document.createElement('div') : row,
    remove() {
      panel.remove();
      reticle.remove();
    },
  };
}

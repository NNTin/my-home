import { useState } from 'react';
import { afterEffects } from '../loading/loading';
import { latestWins } from '../scope/scope';
import { sakuga } from './sakuga';
import { storedIfPossible } from '../storage/storedIfPossible';

export const EFFECTS_KEY = 'my-home.effects';
const FLIP_MS = 1500;
const choices = latestWins();

function stored(): boolean {
  try {
    return window.localStorage.getItem(EFFECTS_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function applyEffectsSetting(): void {
  const fx = sakuga();
  if (fx && !stored()) fx.calm = true;
}

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(stored);
  const set = (next: boolean) => {
    setOn(next);
    storedIfPossible(() => window.localStorage.setItem(EFFECTS_KEY, next ? 'on' : 'off'));
    const fx = sakuga();
    const choice = choices.start();
    if (!fx) return;
    if (next) fx.calm = false;
    else
      choice.onEnd(
        afterEffects(FLIP_MS, () => {
          fx.calm = true;
        }),
      );
  };
  return [on, set];
}

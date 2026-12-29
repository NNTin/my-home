import { useCallback, useState } from 'react';
import { storedIfPossible } from '../storage/storedIfPossible';

export const CEILING_LIGHTS_KEY = 'my-home.ceiling-lights';

export function ceilingLightsStored(): boolean {
  try {
    return window.localStorage.getItem(CEILING_LIGHTS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function useCeilingLights(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(ceilingLightsStored);
  const choose = useCallback((value: boolean) => {
    setOn(value);
    storedIfPossible(() => window.localStorage.setItem(CEILING_LIGHTS_KEY, value ? 'on' : 'off'));
  }, []);
  return [on, choose];
}

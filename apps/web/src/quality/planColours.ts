import { useCallback, useState } from 'react';
import { storedIfPossible } from '../storage/storedIfPossible';

export const PLAN_COLOURS_KEY = 'my-home.plan-colours';

export function planColoursStored(): boolean {
  try {
    return window.localStorage.getItem(PLAN_COLOURS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function usePlanColours(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(planColoursStored);
  const choose = useCallback((value: boolean) => {
    setOn(value);
    storedIfPossible(() => window.localStorage.setItem(PLAN_COLOURS_KEY, value ? 'on' : 'off'));
  }, []);
  return [on, choose];
}

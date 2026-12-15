import { storedIfPossible } from '../../../storage/storedIfPossible';

export const OBJECTS_KEY = 'my-home.android-measure.objects';

export function objectsWanted(): boolean {
  try {
    return window.localStorage.getItem(OBJECTS_KEY) === 'on';
  } catch {
    return false;
  }
}

export function wantObjects(on: boolean): void {
  storedIfPossible(() => window.localStorage.setItem(OBJECTS_KEY, on ? 'on' : 'off'));
}

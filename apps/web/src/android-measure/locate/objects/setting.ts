import { storedIfPossible } from '../../../storage/storedIfPossible';

export const OBJECTS_KEY = 'my-home.android-measure.objects';
export const PEOPLE_KEY = 'my-home.android-measure.people';

function isOn(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === 'on';
  } catch {
    return false;
  }
}

const store = (key: string, on: boolean): void => {
  storedIfPossible(() => window.localStorage.setItem(key, on ? 'on' : 'off'));
};

export const objectsWanted = (): boolean => isOn(OBJECTS_KEY);
export const wantObjects = (on: boolean): void => store(OBJECTS_KEY, on);
export const peopleWanted = (): boolean => isOn(PEOPLE_KEY);
export const wantPeople = (on: boolean): void => store(PEOPLE_KEY, on);

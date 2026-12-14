import { storedIfPossible } from '../storage/storedIfPossible';

export const PETS_KEY = 'my-home.pets';
export const PETS_PARAMETER = 'pets';

type Wanted = 'wander' | 'rest';

const wanted = (value: string | null): Wanted | undefined =>
  value === 'wander' || value === 'rest' ? value : undefined;

function stored(): Wanted | undefined {
  try {
    return wanted(localStorage.getItem(PETS_KEY));
  } catch {
    return undefined;
  }
}

export function wanderWanted(search: string = window.location.search): boolean {
  const asked = wanted(new URLSearchParams(search).get(PETS_PARAMETER));
  return (asked ?? stored() ?? 'wander') === 'wander';
}

export function storeWander(on: boolean): void {
  storedIfPossible(() => localStorage.setItem(PETS_KEY, on ? 'wander' : 'rest'));
}

import { PETS_VERSION, PetsWanted, StoredPets } from '@my-home/shared';
import { readStored, storedValue, writeStored } from '../storage/stored';

export const PETS_KEY = 'my-home.pets';
export const PETS_PARAMETER = 'pets';

const asked = (search: string): PetsWanted | undefined => {
  const parsed = PetsWanted.safeParse(new URLSearchParams(search).get(PETS_PARAMETER));
  return parsed.success ? parsed.data : undefined;
};

const stored = (): PetsWanted | undefined => storedValue(readStored(PETS_KEY, StoredPets))?.value;

export function wanderWanted(search: string = window.location.search): boolean {
  return (asked(search) ?? stored() ?? 'wander') === 'wander';
}

export function storeWander(on: boolean): void {
  writeStored(PETS_KEY, StoredPets, { v: PETS_VERSION, value: on ? 'wander' : 'rest' });
}

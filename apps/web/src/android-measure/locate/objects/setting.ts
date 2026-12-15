let wanted = false;

export const objectsWanted = (): boolean => wanted;

export function wantObjects(on: boolean): void {
  wanted = on;
}

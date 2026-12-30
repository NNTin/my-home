import { CAMERA_INSET_VERSION, StoredCameraInset } from '@my-home/shared';
import { readStored, storedValue, writeStored } from '../storage/stored';
import { insetShown } from './inset';

export const CAMERA_INSET_KEY = 'my-home.camera-inset';

const storedShown = () =>
  storedValue(readStored(CAMERA_INSET_KEY, StoredCameraInset))?.value ?? true;

insetShown.set(storedShown());

export const insetChoice = {
  shown: insetShown.now,
  subscribe: insetShown.subscribe,
  set(on: boolean) {
    writeStored(CAMERA_INSET_KEY, StoredCameraInset, { v: CAMERA_INSET_VERSION, value: on });
    insetShown.set(on);
  },
  reread() {
    insetShown.set(storedShown());
  },
};

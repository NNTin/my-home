import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { leave, onLeave } from './leave';

export function ReleaseOnLeave() {
  const get = useThree((state) => state.get);
  useEffect(
    () =>
      onLeave(window, () => {
        const { scene, gl } = get();
        leave(scene, gl);
      }),
    [get],
  );
  return null;
}

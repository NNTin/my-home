import { useEffect, useMemo } from 'react';
import type { Graphics } from '../graphics/settings';
import { haloMesh } from '../lighting/lampHalos';
import type { Emitter } from '../lighting/lamps';

export const halosShown = (graphics: Graphics | undefined): boolean =>
  graphics?.lampLight === 'baked' && !graphics.bloom;

export function LampHalos({
  emitters,
  graphics,
}: {
  emitters: readonly Emitter[];
  graphics: Graphics | undefined;
}) {
  const shown = halosShown(graphics);
  const mesh = useMemo(
    () => (shown && emitters.length > 0 ? haloMesh(emitters) : undefined),
    [shown, emitters],
  );
  useEffect(
    () => () => {
      mesh?.geometry.dispose();
      mesh?.material.dispose();
    },
    [mesh],
  );
  return mesh ? <primitive object={mesh} /> : null;
}

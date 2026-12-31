import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { insetLayout, insetRect, useInsetShown } from '../cameras/inset';
import { lensView } from '../cameras/look';
import { usePtz, type PlacedCamera } from '../cameras/ptz-store';
import { cameraInset } from './cameraInset';
import type { FurnitureView } from './FurnitureLayer';
import { useFrameControl } from './frameControl';
import { useFrameRequest } from '../graphics/frameRequests';

function InsetOf({ piece, camera }: { piece: FurnitureView; camera: PlacedCamera }) {
  const state = usePtz(piece.id, camera) ?? camera.home;
  const shown = useInsetShown();
  const { width, height } = useThree((s) => s.size);
  const invalidate = useFrameRequest('camera-inset');
  const governor = useFrameControl()?.governor;
  useEffect(() => {
    const stage = { width, height };
    const layout = insetLayout(stage);
    const rect = shown && layout ? insetRect(stage, layout, camera.capability.aspect) : undefined;
    const view = rect && lensView(piece, state, camera.capability);
    const aim = rect &&
      view && {
        id: piece.id,
        view,
        rect,
        stage,
        wanted: () => governor?.effective !== 'fast',
      };
    if (cameraInset.aimAt(aim || undefined)) invalidate();
  });
  useEffect(
    () => () => {
      if (cameraInset.aimAt(undefined)) invalidate();
    },
    [invalidate],
  );
  return null;
}

export function CameraInsetRig({ items }: { items: readonly FurnitureView[] }) {
  const piece = items.find((p) => p.selected && p.camera);
  return piece?.camera ? <InsetOf key={piece.id} piece={piece} camera={piece.camera} /> : null;
}

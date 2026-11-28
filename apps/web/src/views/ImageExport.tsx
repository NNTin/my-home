import { useThree } from '@react-three/fiber';
import { useEffect, type RefObject } from 'react';
import type { PerspectiveCamera } from 'three';
import { useFrameControl } from '../scene/Frame';
import { saveImage } from './exportImage';

export type SaveImage = (view: string) => Promise<void>;

export type ViewCamera = () => { camera: PerspectiveCamera; width: number; height: number };

export function ImageExport({
  actionRef,
  cameraRef,
}: {
  actionRef: RefObject<SaveImage | undefined>;
  cameraRef?: RefObject<ViewCamera | undefined>;
}) {
  const get = useThree((s) => s.get);
  const frame = useFrameControl();
  useEffect(() => {
    actionRef.current = frame && ((view) => saveImage(get(), frame, view));
    if (cameraRef)
      cameraRef.current = () => {
        const { camera, size } = get();
        const copy = (camera as PerspectiveCamera).clone();
        copy.updateMatrixWorld(true);
        return { camera: copy, width: size.width, height: size.height };
      };
    return () => {
      actionRef.current = undefined;
      if (cameraRef) cameraRef.current = undefined;
    };
  }, [get, frame, actionRef, cameraRef]);
  return null;
}

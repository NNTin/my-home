import { createRoot, extend } from '@react-three/fiber';
import { WEB_THREE } from '../../controls/elements';

export function arRoot(canvas: HTMLCanvasElement) {
  extend(WEB_THREE);
  return createRoot(canvas);
}

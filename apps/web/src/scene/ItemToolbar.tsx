import { Html } from '@react-three/drei';
import { Vector3, type Camera, type Object3D } from 'three';
import { FurnitureToolbar, type FurnitureToolbarProps } from '../overlay/FurnitureToolbar';
import type { ItemToolbarSlot } from './FurnitureLayer';

const TOOLBAR_HALF_WIDTH = 184;
const TOOLBAR_HEIGHT = 96;
const TOOLBAR_GAP = 12;
const EDGE = 4;
export const HUD_ROW_HEIGHT = 64;

export function toolbarPosition(
  anchor: [number, number],
  size: { width: number; height: number },
): [number, number] {
  const clamp = (value: number, min: number, max: number) =>
    max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
  return [
    clamp(anchor[0], TOOLBAR_HALF_WIDTH + EDGE, size.width - TOOLBAR_HALF_WIDTH - EDGE),
    clamp(anchor[1] - TOOLBAR_GAP, TOOLBAR_HEIGHT + EDGE, size.height - HUD_ROW_HEIGHT),
  ];
}

export const toolbarInView = (ndc: { x: number; y: number; z: number }) =>
  ndc.z < 1 && Math.abs(ndc.x) <= TOOLBAR_VIEW_MARGIN && Math.abs(ndc.y) <= TOOLBAR_VIEW_MARGIN;
const TOOLBAR_VIEW_MARGIN = 1.15;
const OUT_OF_VIEW: [number, number] = [-10000, -10000];

const projected = new Vector3();
const placeToolbar = (
  anchor: Object3D,
  camera: Camera,
  size: { width: number; height: number },
) => {
  projected.setFromMatrixPosition(anchor.matrixWorld).project(camera);
  if (!toolbarInView(projected)) return OUT_OF_VIEW;
  return toolbarPosition(
    [(projected.x + 1) * (size.width / 2), (1 - projected.y) * (size.height / 2)],
    size,
  );
};

const WRAPPER_OVER_THE_PIECE_TAKES_NO_TOUCH = { pointerEvents: 'none' } as const;

function ItemToolbar({ height, toolbar }: { height: number; toolbar: FurnitureToolbarProps }) {
  return (
    <Html
      position={[0, height, 0]}
      zIndexRange={[9, 6]}
      calculatePosition={placeToolbar}
      style={WRAPPER_OVER_THE_PIECE_TAKES_NO_TOUCH}
    >
      <div className="item-toolbar-float">
        <FurnitureToolbar {...toolbar} />
      </div>
    </Html>
  );
}

export const itemToolbar = (
  toolbar: FurnitureToolbarProps | undefined,
): ItemToolbarSlot | undefined =>
  toolbar && ((height) => <ItemToolbar height={height} toolbar={toolbar} />);

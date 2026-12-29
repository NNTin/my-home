import { Html } from '@react-three/drei';
import { useCallback, useRef } from 'react';
import { Vector3, type Camera, type Object3D } from 'three';
import { FurnitureToolbar, type FurnitureToolbarProps } from '../overlay/FurnitureToolbar';
import type { ItemToolbarSlot } from './FurnitureLayer';

const TOOLBAR_HALF_WIDTH = 184;
const TOOLBAR_HEIGHT = 96;
const TOOLBAR_GAP = 12;
const EDGE = 4;
export const HUD_ROW_HEIGHT = 64;
export const HUD_TOP_HEIGHT = 112;

export function toolbarPosition(
  anchor: [number, number],
  size: { width: number; height: number },
): [number, number] {
  const clamp = (value: number, min: number, max: number) =>
    max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
  return [
    clamp(anchor[0], TOOLBAR_HALF_WIDTH + EDGE, size.width - TOOLBAR_HALF_WIDTH - EDGE),
    clamp(anchor[1] - TOOLBAR_GAP, HUD_TOP_HEIGHT + TOOLBAR_HEIGHT, size.height - HUD_ROW_HEIGHT),
  ];
}

export const toolbarInView = (ndc: { x: number; y: number; z: number }) =>
  ndc.z < 1 && Math.abs(ndc.x) <= TOOLBAR_VIEW_MARGIN && Math.abs(ndc.y) <= TOOLBAR_VIEW_MARGIN;
const TOOLBAR_VIEW_MARGIN = 1.15;
const OUT_OF_VIEW: [number, number] = [-10000, -10000];

export function markToolbarInputs(
  float: HTMLElement,
  anchor: [number, number],
  size: { width: number; height: number },
) {
  const at = anchor.map(Math.round).join(',');
  const view = `${size.width}x${size.height}`;
  if (float.dataset.anchor !== at) float.dataset.anchor = at;
  if (float.dataset.view !== view) float.dataset.view = view;
}

const projected = new Vector3();
const placeToolbar = (
  anchor: Object3D,
  camera: Camera,
  size: { width: number; height: number },
  float: HTMLElement | null,
) => {
  projected.setFromMatrixPosition(anchor.matrixWorld).project(camera);
  const onScreen: [number, number] = [
    (projected.x + 1) * (size.width / 2),
    (1 - projected.y) * (size.height / 2),
  ];
  if (float) markToolbarInputs(float, onScreen, size);
  if (!toolbarInView(projected)) return OUT_OF_VIEW;
  return toolbarPosition(onScreen, size);
};

const WRAPPER_OVER_THE_PIECE_TAKES_NO_TOUCH = { pointerEvents: 'none' } as const;

function ItemToolbar({ height, toolbar }: { height: number; toolbar: FurnitureToolbarProps }) {
  const float = useRef<HTMLDivElement>(null);
  const place = useCallback(
    (anchor: Object3D, camera: Camera, size: { width: number; height: number }) =>
      placeToolbar(anchor, camera, size, float.current),
    [],
  );
  return (
    <Html
      position={[0, height, 0]}
      zIndexRange={[9, 6]}
      calculatePosition={place}
      style={WRAPPER_OVER_THE_PIECE_TAKES_NO_TOUCH}
    >
      <div className="item-toolbar-float" ref={float}>
        <FurnitureToolbar {...toolbar} />
      </div>
    </Html>
  );
}

export const itemToolbar = (
  toolbar: FurnitureToolbarProps | undefined,
): ItemToolbarSlot | undefined =>
  toolbar && ((height) => <ItemToolbar height={height} toolbar={toolbar} />);

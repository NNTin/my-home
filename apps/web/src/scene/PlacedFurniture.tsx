import { useMemo } from 'react';
import { UNSEEN } from '../lighting/unseen';
import { ceilingLightsSplit } from './ceilingLights';
import {
  FurnitureLayer,
  type FurnitureHandlers,
  type FurnitureView,
  type ItemToolbarSlot,
} from './FurnitureLayer';

export function PlacedFurniture({
  items,
  ceilingLights,
  handlers,
  touch = false,
  toolbar,
  editable = true,
}: {
  items: readonly FurnitureView[];
  ceilingLights: boolean;
  handlers: FurnitureHandlers;
  touch?: boolean;
  toolbar?: ItemToolbarSlot | undefined;
  editable?: boolean;
}) {
  const { drawn, unseen } = useMemo(
    () => ceilingLightsSplit(items, ceilingLights),
    [items, ceilingLights],
  );
  return (
    <>
      <FurnitureLayer
        items={drawn}
        handlers={handlers}
        touch={touch}
        toolbar={toolbar}
        editable={editable}
      />
      {unseen.length > 0 && (
        <group visible={false} userData={{ [UNSEEN]: true }}>
          <FurnitureLayer items={unseen} handlers={handlers} inert />
        </group>
      )}
    </>
  );
}

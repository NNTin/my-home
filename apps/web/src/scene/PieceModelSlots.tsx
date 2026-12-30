import type { PieceModelId } from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
} from 'react';
import type { Vec3 } from '../geom/types';
import type { PlacedCamera } from '../cameras/ptz-store';
import { useFrameControl } from './frameControl';
import { modelLayer, type ModelLayer } from './modelLayer';
import { modelledPieces } from './modelledPieces';
import { modelsSource, type ModelsState } from './modelsState';

type Pieces = ComponentProps<ModelLayer['PieceModels']>;

function PiecesMissing({ onSettled }: Pick<Pieces, 'onSettled'>) {
  useEffect(() => onSettled('failed'), [onSettled]);
  return null;
}

const PieceModels = lazy(async () => ({
  default: (await modelLayer())?.PieceModels ?? PiecesMissing,
}));

export interface ModelledItem {
  id: string;
  model?: PieceModelId | undefined;
  position: Vec3;
  rotationY: number;
  camera?: PlacedCamera | undefined;
}

export interface PieceModelFrame {
  setMoving(source: string, moving: boolean): void;
  materialsChanged(): void;
}

const NONE: ReadonlySet<string> = new Set();
export const PIECE_MODELS_SOURCE = 'piece-models';

export function PieceModelsInScene({ items }: { items: readonly ModelledItem[] }) {
  const control = useFrameControl();
  const frame = useMemo(
    () =>
      control && {
        setMoving: (source: string, moving: boolean) => control.governor.setMoving(source, moving),
        materialsChanged: () => control.materialsChanged(),
      },
    [control],
  );
  return <PieceModelsHeld items={items} frame={frame} />;
}

export function PieceModelsHeld({
  items,
  frame,
}: {
  items: readonly ModelledItem[];
  frame?: PieceModelFrame | undefined;
}) {
  const scene = useThree((s) => s.scene);
  const placed = useMemo(
    () =>
      items.flatMap(({ id, model, position, rotationY, camera }) =>
        model ? [{ id, model, position, rotationY, camera }] : [],
      ),
    [items],
  );
  const wanted = useMemo(
    () => [...new Set(placed.map(({ model }) => model))].sort().join(' '),
    [placed],
  );
  const [models] = useState(() => modelsSource());
  useLayoutEffect(() => {
    if (!wanted) return;
    models.set('loading');
    frame?.setMoving(PIECE_MODELS_SOURCE, true);
    return () => {
      frame?.setMoving(PIECE_MODELS_SOURCE, false);
      models.clear();
      modelledPieces.set(scene, NONE);
    };
  }, [wanted, frame, models, scene]);
  const settled = useCallback(
    (outcome: Exclude<ModelsState, 'loading'>) => {
      models.set(outcome);
      frame?.setMoving(PIECE_MODELS_SOURCE, false);
    },
    [frame, models],
  );
  const drawn = useCallback((ids: ReadonlySet<string>) => modelledPieces.set(scene, ids), [scene]);
  if (!placed.length) return null;
  return (
    <Suspense fallback={null}>
      <PieceModels items={placed} frame={frame} onSettled={settled} onDrawn={drawn} />
    </Suspense>
  );
}

import { MODEL_TURN, type PieceModelId, type PtzState } from '@my-home/shared';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Object3D } from 'three';
import type { Vec3 } from '../geom/types';
import { modelsWarmed } from '../actors/report';
import { afterLoading, loadingScreenUp } from '../loading/loading';
import { inScope } from '../scope/scope';
import { loadPieceModel, type LoadedPiece } from './piece-load';
import { usePtz, type PlacedCamera } from '../cameras/ptz-store';
import type { ModelsOutcome } from './useDrawn';
import { useFrameRequest } from '../graphics/frameRequests';
import type { PerfGroup } from '@my-home/shared/perf-measure';

const MODELS = { perfGroup: 'models' satisfies PerfGroup } as const;

export interface PlacedModel {
  id: string;
  model: PieceModelId;
  position: Vec3;
  rotationY: number;
  camera?: PlacedCamera | undefined;
}

export interface PieceFrame {
  materialsChanged(): void;
}

export const ASSET_TURN = MODEL_TURN;

const RAD = Math.PI / 180;

const IDLE_FALLBACK_MS = 200;
type Loaded = ReadonlyMap<PieceModelId, LoadedPiece>;
const NONE: Loaded = new Map();

const keyOf = ({ id, model }: Pick<PlacedModel, 'id' | 'model'>) => `${model} ${id}`;

function usePieceAssets(wanted: string, onFailed: () => void) {
  const [loaded, setLoaded] = useState<{ models: Loaded; failed: boolean }>({
    models: NONE,
    failed: false,
  });
  useEffect(
    () =>
      inScope((scope) => {
        if (!wanted) return;
        const ids = wanted.split(' ') as PieceModelId[];
        const load = async () => {
          const results = await Promise.allSettled(ids.map((id) => loadPieceModel(id)));
          if (scope.ended) return;
          const models = new Map<PieceModelId, LoadedPiece>();
          ids.forEach((id, i) => {
            const result = results[i];
            if (result?.status === 'fulfilled') models.set(id, result.value);
          });
          setLoaded({ models, failed: models.size < ids.length });
          if (models.size === 0) onFailed();
        };
        if (!loadingScreenUp()) return void load();
        scope.onEnd(afterLoading(() => scope.idle(() => void load(), IDLE_FALLBACK_MS)));
      }),
    [wanted, onFailed],
  );
  return loaded;
}

export function placedRoots(keys: string, models: Loaded): ReadonlyMap<string, Object3D> {
  const roots = new Map<string, Object3D>();
  for (const key of keys ? keys.split('|') : []) {
    const model = models.get(key.slice(0, key.indexOf(' ')) as PieceModelId);
    if (!model) continue;
    const root = model.scene.clone(true);
    root.rotation.y = ASSET_TURN;
    roots.set(key, root);
  }
  return roots;
}

export function turnHead(root: Object3D, state: Pick<PtzState, 'pan' | 'tilt'>): void {
  const pan = root.getObjectByName('pan');
  const tilt = root.getObjectByName('tilt');
  if (pan) pan.rotation.y = -state.pan * RAD;
  if (tilt) tilt.rotation.x = state.tilt * RAD;
}

function PlacedPiece({ item, root }: { item: PlacedModel; root: Object3D }) {
  const invalidate = useFrameRequest('piece-models');
  const state = usePtz(item.id, item.camera);
  const [pan, tilt] = [state?.pan, state?.tilt];
  useLayoutEffect(() => {
    if (pan === undefined || tilt === undefined) return;
    turnHead(root, { pan, tilt });
    invalidate();
  }, [root, pan, tilt, invalidate]);
  return (
    <group position={item.position} rotation={[0, item.rotationY, 0]}>
      <primitive object={root} />
    </group>
  );
}

export function PieceModels({
  items,
  frame,
  onSettled,
  onDrawn,
}: {
  items: readonly PlacedModel[];
  frame?: PieceFrame | undefined;
  onSettled(outcome: ModelsOutcome): void;
  onDrawn(ids: ReadonlySet<string>): void;
}) {
  const invalidate = useFrameRequest('piece-models');
  const gl = useThree((s) => s.gl);
  const wanted = useMemo(
    () => [...new Set(items.map(({ model }) => model))].sort().join(' '),
    [items],
  );
  const keys = useMemo(() => items.map(keyOf).sort().join('|'), [items]);
  const failed = useCallback(() => onSettled('failed'), [onSettled]);
  const loaded = usePieceAssets(wanted, failed);
  const roots = useMemo(() => placedRoots(keys, loaded.models), [keys, loaded.models]);
  const warming = useRef<{ since: number; frame: number | undefined } | undefined>(undefined);

  useLayoutEffect(() => {
    if (!roots.size) return;
    frame?.materialsChanged();
    warming.current = { since: performance.now(), frame: gl.info?.render?.frame };
    invalidate();
  }, [roots, frame, gl, invalidate]);

  useFrame(() => {
    const warm = warming.current;
    if (!warm) return;
    if (warm.frame !== undefined && gl.info?.render?.frame === warm.frame) return invalidate();
    warming.current = undefined;
    modelsWarmed([...loaded.models.keys()], performance.now() - warm.since);
    onDrawn(new Set([...roots.keys()].map((key) => key.slice(key.indexOf(' ') + 1))));
    onSettled(loaded.failed ? 'failed' : 'ready');
  });

  return (
    <group userData={MODELS}>
      {items.map((item) => {
        const root = roots.get(keyOf(item));
        return root ? <PlacedPiece key={item.id} item={item} root={root} /> : null;
      })}
    </group>
  );
}

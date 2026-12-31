import type { DeviceClass, ModelId } from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CircleGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  MeshBasicMaterial,
  RingGeometry,
  type WebGLRenderer,
} from 'three';
import type { Actor } from '../actors/actor';
import { modelsWarmed } from '../actors/report';
import { afterLoading, loadingScreenUp } from '../loading/loading';
import { inScope } from '../scope/scope';
import { createInstance, type LoadedModel, type ModelInstance } from './instance';
import { loadModel } from './load';
import { useFrameRequest } from '../graphics/frameRequests';

export type ModelsOutcome = 'ready' | 'failed';

export interface Drawn {
  actor: Actor;
  instance: ModelInstance;
  model: LoadedModel;
}

const SHADOW_OPACITY = 0.4;
const RING_OPACITY = 0.9;
const IDLE_FALLBACK_MS = 200;

type Loaded = ReadonlyMap<ModelId, LoadedModel>;
const NONE: Loaded = new Map();

function useModels(
  wanted: string,
  device: DeviceClass,
  gl: WebGLRenderer,
  onSettled: (outcome: ModelsOutcome) => void,
): Loaded {
  const [loaded, setLoaded] = useState<Loaded>(NONE);
  useEffect(
    () =>
      inScope((scope) => {
        if (!wanted) return;
        const ids = wanted.split(' ') as ModelId[];
        const load = async () => {
          const results = await Promise.allSettled(ids.map((id) => loadModel(id, device)));
          if (scope.ended) return;
          const next = new Map<ModelId, LoadedModel>();
          ids.forEach((id, i) => {
            const result = results[i];
            if (result?.status === 'fulfilled') next.set(id, result.value);
          });
          const atlases = [
            ...new Set([...next.values()].flatMap(({ texture }) => (texture ? [texture] : []))),
          ];
          const upload = () => {
            const [atlas] = atlases.splice(0, 1);
            if (atlas) gl.initTexture(atlas);
            if (atlases.length) return void scope.after(0, upload);
            setLoaded(next);
            if (next.size < ids.length) onSettled('failed');
          };
          upload();
        };
        if (!loadingScreenUp()) return void load();
        scope.onEnd(afterLoading(() => scope.idle(() => void load(), IDLE_FALLBACK_MS)));
      }),
    [wanted, device, gl, onSettled],
  );
  return loaded;
}

function contactShadow() {
  const disc = new CircleGeometry(1, 32);
  const colours = new Float32Array(disc.getAttribute('position').count * 4);
  colours[3] = 1;
  disc.setAttribute('color', new Float32BufferAttribute(colours, 4));
  return disc;
}

export function useActorShapes() {
  const shapes = useMemo(
    () => ({
      shadow: contactShadow(),
      ring: new RingGeometry(1.5, 1.9, 32),
      pick: new CylinderGeometry(1, 1, 1, 12),
      shadowMaterial: new MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: SHADOW_OPACITY,
        depthWrite: false,
        toneMapped: false,
      }),
      ringMaterial: new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: RING_OPACITY,
        depthWrite: false,
        toneMapped: false,
      }),
      pickMaterial: new MeshBasicMaterial({ visible: false }),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const made of Object.values(shapes)) made.dispose();
    },
    [shapes],
  );
  return shapes;
}

export function useDrawn(
  actors: readonly Actor[],
  materialsChanged: (() => void) | undefined,
  onSettled: (outcome: ModelsOutcome) => void,
  device: DeviceClass = 'desktop',
) {
  const invalidate = useFrameRequest('drawn');
  const gl = useThree((s) => s.gl);
  const wanted = useMemo(
    () => [...new Set(actors.map(({ model }) => model))].sort().join(' '),
    [actors],
  );
  const loaded = useModels(wanted, device, gl, onSettled);
  const drawn: readonly Drawn[] = useMemo(
    () =>
      actors.flatMap((actor) => {
        const model = loaded.get(actor.model);
        return model ? [{ actor, model, instance: createInstance(model) }] : [];
      }),
    [actors, loaded],
  );
  const warming = useRef<{ since: number; frame: number | undefined } | undefined>(undefined);

  useLayoutEffect(() => {
    if (!drawn.length) return;
    for (const model of new Set(drawn.map((item) => item.model))) {
      if (model.texture) gl.initTexture(model.texture);
    }
    materialsChanged?.();
    warming.current = { since: performance.now(), frame: gl.info?.render?.frame };
    invalidate();
    return () => {
      for (const { instance } of drawn) instance.dispose();
    };
  }, [drawn, gl, materialsChanged, invalidate]);

  const warmed = (now: number) => {
    const warm = warming.current;
    if (!warm) return;
    if (warm.frame !== undefined && gl.info?.render?.frame === warm.frame) return invalidate();
    warming.current = undefined;
    modelsWarmed([...new Set(drawn.map(({ actor }) => actor.model))], now - warm.since);
    onSettled('ready');
  };
  return { drawn, warmed };
}

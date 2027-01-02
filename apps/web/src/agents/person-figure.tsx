import type { DeviceClass, PersonModelId, SpotPosture } from '@my-home/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Mesh, type Material } from 'three';
import { createInstance, type LoadedModel, type ModelInstance } from '../models/instance';
import { loadModel } from '../models/load';
import { inScope } from '../scope/scope';
import { personPlay, showPlay, type PersonPlay } from './person-clips';

export const PERSON_MODEL: PersonModelId = 'person.ada';

export function usePersonModel(device: DeviceClass = 'desktop'): LoadedModel | undefined {
  const [loaded, setLoaded] = useState<LoadedModel>();
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const model = await loadModel(PERSON_MODEL, device);
          if (!scope.ended) setLoaded(model);
        } catch {
          return;
        }
      }),
    [device],
  );
  return loaded;
}

export function restingPlay(loaded: LoadedModel, posture: SpotPosture): PersonPlay {
  const state = posture;
  return personPlay(loaded.row.clips, {
    state,
    now: 0,
    since: { state, since: 0, from: undefined },
  });
}

function fadedMaterial(material: Material): Material {
  const own = material.clone();
  own.transparent = true;
  own.depthWrite = false;
  return own;
}

export function PersonFigure({
  loaded,
  faded,
  onInstance,
}: {
  loaded: LoadedModel;
  faded?: ((material: Material | null) => void) | undefined;
  onInstance(person: ModelInstance | null): void;
}) {
  const fading = faded !== undefined;
  const person = useMemo(() => {
    const made = createInstance(loaded);
    if (fading) {
      const material = fadedMaterial(loaded.material);
      made.root.traverse((node) => {
        if (node instanceof Mesh) node.material = material;
      });
      made.root.userData.faded = material;
    }
    return made;
  }, [loaded, fading]);
  const tell = useRef({ onInstance, faded });
  useEffect(() => {
    tell.current = { onInstance, faded };
  });
  useEffect(() => {
    const material = person.root.userData.faded as Material | undefined;
    tell.current.onInstance(person);
    tell.current.faded?.(material ?? null);
    return () => {
      tell.current.onInstance(null);
      tell.current.faded?.(null);
      material?.dispose();
      person.dispose();
    };
  }, [person]);
  return <primitive object={person.root} dispose={null} />;
}

export function RestingPerson({ loaded, posture }: { loaded: LoadedModel; posture: SpotPosture }) {
  const person = useMemo(() => createInstance(loaded), [loaded]);
  useEffect(() => {
    showPlay(person, restingPlay(loaded, posture));
  }, [person, loaded, posture]);
  useEffect(() => () => person.dispose(), [person]);
  return <primitive object={person.root} dispose={null} />;
}

import { useEffect, useEffectEvent, useMemo, useState, type RefObject } from 'react';
import { inScope } from '../scope/scope';
import { SkBadge } from '../hud/SkBadge';
import type { HomeScene } from '../builder/buildHome';
import type { PlacementDraw } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import { finishMaterials } from '../finishes/materials';
import type { EmitterSource } from '../lighting/lamps';
import { rigFor, withSceneTime, type Backdrop } from '../lighting/rig';
import type { SceneTime } from '../lighting/sceneTime';
import { useHeldSceneTime } from '../lighting/useSceneTime';
import type { TraceInputs } from './traceInputs';
import type { SaveImage, ViewCamera } from './ImageExport';
import { sectionPlane, viewRig, type NamedView } from './named';
import { NO_RENDER, renderSupport } from '../graphics/renderSupport';
import type { Looks } from '../quality/viewLooks';

type Furniture = readonly (PlacementDraw & EmitterSource)[];

export interface RenderModeProps {
  scene: HomeScene;
  furnitureFor(visibility: Visibility): Furniture;
  loading: boolean;
  looks: Looks;
  phone: boolean;
  on: boolean;
  visibility: Visibility;
  furniture: Furniture;
  view: NamedView | undefined;
  backdrop: Backdrop;
  sceneTime?: SceneTime | undefined;
  sceneSimulated?: boolean;
  northBearing?: number;
  lightsOff?: ReadonlySet<string> | undefined;
  camera: RefObject<ViewCamera | undefined>;
  saveRef: RefObject<SaveImage | undefined>;
  onClose(): void;
  onNotice(message: string): void;
}

export function renderRequest(search: string): { measure: boolean; anyAdapter: boolean } {
  const params = new URLSearchParams(search);
  return {
    measure: params.get('render') === 'measure',
    anyAdapter: params.get('adapter') === 'any',
  };
}

type Chunk = typeof import('../render-mode/render-path');

type Loaded = { chunk?: Chunk; refused?: string };

function useRenderChunk(wanted: boolean, anyAdapter: boolean): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({});
  const asked = wanted && !loaded.chunk;
  useEffect(() => {
    if (!asked) return;
    return inScope(async (scope) => {
      let chunk: Chunk;
      try {
        const support = await renderSupport();
        if (support === 'none' || (support === 'software' && !anyAdapter)) {
          if (!scope.ended) setLoaded({ refused: NO_RENDER });
          return;
        }
        chunk = await import('../render-mode/render-path');
      } catch {
        if (!scope.ended) setLoaded({ refused: 'Render mode could not be loaded' });
        return;
      }
      if (!scope.ended) setLoaded({ chunk });
    });
  }, [asked, anyAdapter]);
  return loaded;
}

export function RenderMode({
  scene,
  furnitureFor,
  loading,
  looks: { planColours, ceilingLights },
  phone,
  on,
  visibility,
  furniture,
  view,
  backdrop,
  sceneTime: shownTime,
  sceneSimulated = false,
  northBearing = 0,
  lightsOff,
  camera,
  saveRef,
  onClose,
  onNotice,
}: RenderModeProps) {
  const [request] = useState(() => renderRequest(window.location.search));
  const measure = request.measure && !phone;
  const { chunk, refused } = useRenderChunk(measure || (on && !phone), request.anyAdapter);

  const refuse = useEffectEvent((reason: string) => {
    onNotice(reason);
    onClose();
  });
  useEffect(() => {
    if (!on || measure || (!refused && !phone)) return;
    refuse(refused ?? NO_RENDER);
  }, [on, measure, refused, phone]);

  const rigView = view && viewRig(view);
  const rigKind = rigView?.kind ?? 'free';
  const look = rigView?.kind === 'section' ? rigView.look : undefined;
  const at = view?.kind === 'section' ? view.at : undefined;
  const viewKey = view && JSON.stringify(view);
  const sceneTime = useHeldSceneTime(shownTime, sceneSimulated, on);
  const inputs = useMemo((): TraceInputs => {
    const rig = rigFor(
      rigKind === 'section' ? { kind: 'section', look: look ?? 'north' } : { kind: rigKind },
    );
    return {
      scene,
      placements: furniture,
      visibility,
      planColours,
      ceilingLights,
      rig: sceneTime
        ? withSceneTime({ ...rig, backdrop }, sceneTime, northBearing)
        : { ...rig, backdrop },
      eye: rigKind === 'eye',
      plane: look !== undefined && at !== undefined ? sectionPlane(scene, { look, at }) : undefined,
      ground: viewKey !== undefined,
      materials: finishMaterials('desktop'),
      lightsOff,
    };
  }, [
    scene,
    furniture,
    visibility,
    planColours,
    ceilingLights,
    backdrop,
    rigKind,
    look,
    at,
    viewKey,
    sceneTime,
    northBearing,
    lightsOff,
  ]);

  if (request.measure) {
    const message = phone ? NO_RENDER : refused;
    if (message)
      return (
        <SkBadge className="render-unsupported" shown kind="warn" data-render="unsupported">
          {message}
        </SkBadge>
      );
    if (!chunk || loading) return null;
    return (
      <chunk.Gate
        inputs={{
          scene,
          furnitureFor,
          planColours,
          materials: finishMaterials('desktop'),
        }}
      />
    );
  }
  if (!on || phone || !chunk) return null;
  return (
    <chunk.RenderStill
      inputs={inputs}
      camera={camera}
      name={view?.kind ?? 'free'}
      saveRef={saveRef}
      onClose={onClose}
      onNotice={onNotice}
    />
  );
}

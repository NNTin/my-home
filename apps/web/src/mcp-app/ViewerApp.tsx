import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { WebGLRenderer } from 'three';
import { SkButton } from '../hud/SkButton';
import { RoomChip } from '../overlay/RoomChip';
import type { FrameGovernor } from '../quality/governor';
import { useFrameControl } from '../scene/Frame';
import type { FurnitureHandlers } from '../scene/FurnitureLayer';
import { RoomOutline } from '../scene/RoomOutline';
import { FrameView, SceneCanvas, SceneOrbit, useFrameGovernor } from '../scene/SceneCanvas';
import type { PieceHandlers } from '../scene/ShellMeshes';
import { inScope } from '../scope/scope';
import { roomFloorAt } from '../placements/rooms';
import { viewRig } from '../views/named';
import { groundPlace, nearFor, Stage } from '../views/Stage';
import { aboutMarkdown, type Drawing } from './about';
import { cameraOf, captureView } from './capture';
import { shotFor } from './shots';
import type { Viewer, ViewerState } from './controller';
import type { LoadedScene } from './load';

const NO_FURNITURE: never[] = [];
const IDLE: FurnitureHandlers = {
  onSelect: () => {},
  onMoveStart: () => {},
  onMove: () => {},
  onRotateStart: () => {},
  onRotate: () => {},
  onDragEnd: () => {},
};

const RESTORE_MS = 500;

function Watch({
  viewer,
  scene,
  target,
  frameKey,
  applied,
  onRenderer,
  onLost,
}: {
  viewer: Viewer;
  scene: LoadedScene;
  target: readonly [number, number, number];
  frameKey: number | undefined;
  applied: RefObject<number | undefined>;
  onRenderer(gl: WebGLRenderer | undefined): void;
  onLost(): void;
}) {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const frame = useFrameControl();
  const framed = useRef(target);
  const wanted = useRef(frameKey);
  useEffect(() => {
    framed.current = target;
    wanted.current = frameKey;
  });
  useEffect(
    () =>
      inScope((scope) => {
        const canvas = gl.domElement;
        const shown = () => cameraOf(get(), framed.current);
        onRenderer(gl);
        scope.onEnd(() => onRenderer(undefined));
        scope.listen(canvas, 'webglcontextlost', () => onLost());
        const settled = () =>
          canvas.getAttribute('data-frame') === 'settled' &&
          (wanted.current === undefined || applied.current === wanted.current) &&
          viewer.drawn(shown());
        const observer = new MutationObserver(settled);
        observer.observe(canvas, { attributes: true, attributeFilter: ['data-frame'] });
        scope.onEnd(() => observer.disconnect());
        if (frame) {
          const committed = () =>
            new Promise<void>((resolve) => {
              scope.frame(() => scope.frame(() => resolve()));
            });
          const place = groundPlace(scene.base);
          const reach = Math.hypot(place.radius, scene.base.bounds.max[1] - place.center[1]);
          const nearOf = ([px, py, pz]: readonly [number, number, number]) =>
            nearFor(
              Math.hypot(px - place.center[0], py - place.center[1], pz - place.center[2]),
              reach,
            );
          let restore = scope.child();
          viewer.onCapture(async (request) => {
            const shot =
              request.view && shotFor(scene, request.view, request.width / request.height);
            if (request.view && !shot) throw new Error('The view has nothing to show for that');
            restore.end();
            const cut = shot?.cut;
            if (cut !== viewer.getState().cut) {
              viewer.setCut(cut);
              await committed();
            }
            const camera = request.camera ?? shot?.camera;
            try {
              return await captureView(
                get,
                frame,
                { ...request, ...(camera && { camera }) },
                shown(),
                nearOf,
              );
            } finally {
              if (cut !== undefined) {
                restore = scope.child();
                restore.after(RESTORE_MS, () => viewer.setCut(undefined));
              }
            }
          });
          scope.onEnd(() => viewer.onCapture(undefined));
        }
        settled();
      }),
    [gl, get, frame, viewer, scene, applied, onRenderer, onLost],
  );
  return null;
}

function Picture({
  viewer,
  state,
  scene,
  governor,
  touch,
  turning,
  onRenderer,
  onLost,
}: {
  viewer: Viewer;
  state: ViewerState;
  scene: LoadedScene;
  governor: FrameGovernor;
  touch: boolean;
  turning: boolean;
  onRenderer(gl: WebGLRenderer | undefined): void;
  onLost(): void;
}) {
  const backdrop = state.context.theme === 'dark' ? 'studio-dark' : 'studio-light';
  const applied = useRef<number | undefined>(undefined);
  const selected = scene.rooms.find((r) => r.id === state.selected);
  const picked = state.piece?.useId;
  const pieces = useMemo(
    (): PieceHandlers => ({
      onSelectPiece: (id) => viewer.selectPiece(id),
      highlightId: picked,
      onSelectRoom: (point) =>
        viewer.selectRoom(roomFloorAt(scene.base, scene.visibility, point)?.roomId),
    }),
    [viewer, scene, picked],
  );
  const handlers = useMemo(
    (): FurnitureHandlers => ({ ...IDLE, onSelect: (id) => viewer.selectPiece(id) }),
    [viewer],
  );
  const drawn = useMemo(
    () => (state.cut === undefined ? scene : scene.cutFor(state.cut)),
    [scene, state.cut],
  );
  const furniture = useMemo(
    () =>
      picked === undefined || state.cut !== undefined
        ? drawn.furniture
        : drawn.furniture.map((item) => (item.id === picked ? { ...item, selected: true } : item)),
    [drawn, picked, state.cut],
  );
  return (
    <SceneCanvas
      scene={drawn.shown}
      visibility={scene.visibility}
      furniture={furniture}
      handlers={handlers}
      governor={governor}
      rigView={viewRig(scene.view)}
      backdrop={backdrop}
      touch={touch}
      editable={false}
      pieces={pieces}
      touchAction={turning ? 'none' : 'pan-y'}
    >
      {selected && <RoomOutline outline={selected.floor.outline} y={selected.floor.y} />}
      {turning && <SceneOrbit target={state.frame?.center ?? [0, 0, 0]} governor={governor} />}
      <FrameView frame={state.frame} onApplied={(key) => (applied.current = key)} />
      <Stage
        scene={scene.base}
        view={scene.view}
        backdrop={backdrop}
        visibility={scene.visibility}
        furniture={NO_FURNITURE}
      />
      <Watch
        viewer={viewer}
        scene={scene}
        target={state.frame?.center ?? [0, 0, 0]}
        frameKey={state.frame?.key}
        applied={applied}
        onRenderer={onRenderer}
        onLost={onLost}
      />
    </SceneCanvas>
  );
}

function drawingOf(gl: WebGLRenderer | undefined, governor: FrameGovernor): Drawing | undefined {
  if (!gl) return undefined;
  const context = gl.getContext();
  const unmasked = context.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: String(
      context.getParameter(unmasked ? unmasked.UNMASKED_RENDERER_WEBGL : context.RENDERER),
    ),
    pixelRatio: gl.getPixelRatio(),
    canvas: [gl.domElement.width, gl.domElement.height],
    frameMs: governor.perf().medianFrameMs,
    textures: {
      loaded: governor.perf().textureFiles,
      failed: governor.perf().textureFailures,
    },
  };
}

export function ViewerApp({ viewer }: { viewer: Viewer }) {
  const state = useSyncExternalStore(viewer.subscribe, viewer.getState);
  const governor = useFrameGovernor('fast', false);
  const root = useRef<HTMLDivElement>(null);
  const renderer = useRef<WebGLRenderer | undefined>(undefined);
  const [picture, setPicture] = useState<{ shown: boolean; lost: boolean; key: number }>({
    shown: true,
    lost: false,
    key: 0,
  });
  const [about, setAbout] = useState<string>();

  const { context, scene } = state;
  const touch = context.deviceCapabilities?.touch ?? context.platform === 'mobile';
  const fullscreen = context.displayMode === 'fullscreen';
  const turning = fullscreen || !touch;
  const canExpand = (context.availableDisplayModes ?? []).includes(
    fullscreen ? 'inline' : 'fullscreen',
  );
  const maxHeight = context.containerDimensions?.maxHeight;
  const fills = fullscreen || context.containerDimensions?.height !== undefined;

  const callbacks = useMemo(
    () => ({
      onRenderer(gl: WebGLRenderer | undefined) {
        renderer.current = gl;
      },
      onLost() {
        setPicture((now) => (now.shown ? { ...now, lost: true } : now));
      },
    }),
    [],
  );

  useEffect(() => {
    viewer.onTeardown(() => setPicture((now) => ({ ...now, shown: false, lost: false })));
  }, [viewer]);

  useEffect(
    () =>
      inScope((scope) => {
        const element = root.current;
        if (!element || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() =>
          viewer.resized(Math.ceil(element.offsetWidth), Math.ceil(element.offsetHeight)),
        );
        observer.observe(element);
        scope.onEnd(() => observer.disconnect());
      }),
    [viewer],
  );

  const selected = scene?.rooms.find((r) => r.id === state.selected);
  return (
    <div
      ref={root}
      className="mcp-view"
      data-phase={picture.shown ? state.phase : 'ended'}
      data-focus={scene ? (state.focus ?? 'apartment') : undefined}
      data-display={fullscreen ? 'fullscreen' : 'inline'}
      data-fills={fills || undefined}
      data-theme={context.theme ?? 'light'}
      style={{
        ...(maxHeight && !fills ? { maxHeight: `${maxHeight}px` } : undefined),
        ...(context.safeAreaInsets && {
          ['--mcp-safe-bottom' as string]: `${context.safeAreaInsets.bottom}px`,
        }),
      }}
    >
      <div className="mcp-picture">
        {scene && picture.shown && !picture.lost && (
          <Picture
            key={picture.key}
            viewer={viewer}
            state={state}
            scene={scene}
            governor={governor}
            touch={touch}
            turning={turning}
            onRenderer={callbacks.onRenderer}
            onLost={callbacks.onLost}
          />
        )}
        {picture.lost && (
          <div className="mcp-again">
            <SkButton
              variant="primary"
              onClick={() => setPicture((now) => ({ shown: true, lost: false, key: now.key + 1 }))}
            >
              Tap to show the view again
            </SkButton>
          </div>
        )}
        {state.message && (
          <p className="mcp-status" role="status">
            {state.message}
          </p>
        )}
        {state.piece && (
          <div className="mcp-chip" aria-label="Selected piece">
            <p>
              <strong>{state.piece.name}</strong>
            </p>
          </div>
        )}
        {selected && (
          <div className="mcp-chip">
            <RoomChip
              room={{
                name: selected.name,
                levelName: selected.levelName,
                apartmentName: selected.apartmentName,
                onFocus: () => viewer.focusRoom(selected.id),
              }}
            />
          </div>
        )}
      </div>
      {scene && (
        <div className="mcp-rooms" role="group" aria-label="Rooms">
          <SkButton
            size="compact"
            variant="secondary"
            pressed={state.focus === null}
            onClick={() => viewer.focusRoom(null)}
          >
            Whole apartment
          </SkButton>
          {scene.rooms.map((room) => (
            <SkButton
              key={room.id}
              size="compact"
              variant="secondary"
              pressed={state.focus === room.id}
              onClick={() => viewer.focusRoom(room.id)}
            >
              {room.name}
            </SkButton>
          ))}
        </div>
      )}
      <div className="mcp-tools">
        {canExpand && (
          <SkButton
            size="compact"
            variant="secondary"
            onClick={() => void viewer.toggleFullscreen()}
          >
            {fullscreen ? 'Shrink' : 'Expand'}
          </SkButton>
        )}
        <SkButton
          size="compact"
          variant="secondary"
          expanded={about !== undefined}
          onClick={() =>
            setAbout((now) =>
              now === undefined
                ? aboutMarkdown(
                    state.host,
                    context,
                    state.timings,
                    drawingOf(renderer.current, governor),
                  )
                : undefined,
            )
          }
        >
          About this view
        </SkButton>
      </div>
      {about !== undefined && (
        <textarea
          className="mcp-about"
          aria-label="About this view"
          readOnly
          rows={12}
          value={about}
        />
      )}
    </div>
  );
}

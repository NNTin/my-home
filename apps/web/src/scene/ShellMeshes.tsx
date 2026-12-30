import { useThree, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { Raycaster, type Object3D } from 'three';
import type { HomeScene } from '../builder/buildHome';
import {
  groupShown,
  scenePieceDraws,
  type PieceDraw,
  type ShellOptions,
} from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import { PartsMesh } from './PartsMesh';
import type { PartState } from '../catalog/types';
import { finishMaterials } from '../finishes/materials';
import { onCanvas } from './canvasEvent';
import { shellOf } from './prepared';
import { useFrameControl } from './Frame';
import { useReplacedPieces } from './replacedPieces';
import { curtainOf } from '../curtains/curtainState';
import { CurtainPanels } from './CurtainPanels';
import { isCurtainPanel } from './curtainParts';

export interface PieceHandlers {
  onSelectPiece(id: string | undefined): void;
  highlightId?: string | undefined;
  selectedId?: string | undefined;
  onSelectRoom?(point: [number, number, number]): void;
}

const Pieces = createContext<PieceHandlers | undefined>(undefined);
const HIGHLIGHT: PartState = { selected: true, colliding: false };
const CLICK_SLOP = 6;

function drawn(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function frontmost(scene: Object3D, e: ThreeEvent<MouseEvent>, group: Object3D) {
  const raycaster = new Raycaster(e.ray.origin, e.ray.direction);
  raycaster.camera = e.camera;
  const hit = raycaster
    .intersectObject(scene, true)
    .find((h) => 'isMesh' in h.object && drawn(h.object));
  for (let o: Object3D | null = hit?.object ?? null; o; o = o.parent) if (o === group) return true;
  return false;
}

function Piece({ piece, shown }: { piece: PieceDraw; shown: boolean }) {
  const handlers = useContext(Pieces);
  const get = useThree((s) => s.get);
  const curtain = useMemo(
    () => piece.use && curtainOf({ id: piece.id, values: piece.use.values }),
    [piece],
  );
  const still = useMemo(
    () => (curtain ? piece.parts.filter((p) => !isCurtainPanel(p)) : piece.parts),
    [piece, curtain],
  );
  const state = handlers?.highlightId === piece.id ? HIGHLIGHT : undefined;
  const onClick =
    handlers && shown
      ? (e: ThreeEvent<MouseEvent>) => {
          if (!onCanvas(e.nativeEvent) || e.delta > CLICK_SLOP) return;
          if (!frontmost(get().scene, e, e.eventObject)) return handlers.onSelectPiece(undefined);
          e.stopPropagation();
          handlers.onSelectPiece(piece.id);
        }
      : undefined;
  return (
    <group
      position={piece.position}
      rotation={[piece.rotationX, piece.rotationY, 0, 'YXZ']}
      visible={shown}
      {...(onClick && { onClick })}
    >
      <PartsMesh parts={still} {...(state && { state })} />
      {curtain && piece.use && (
        <CurtainPanels
          curtain={curtain}
          use={piece.use}
          state={state}
          selected={handlers?.selectedId === piece.id}
        />
      )}
    </group>
  );
}

export function ShellMeshes({
  scene,
  visibility,
  pieces,
  planColours = false,
}: {
  scene: HomeScene;
  visibility?: Visibility | undefined;
  pieces?: PieceHandlers | undefined;
  planColours?: ShellOptions['planColours'];
}) {
  const shell = useMemo(() => shellOf(scene, planColours), [scene, planColours]);
  useEffect(() => () => shell.forEach((b) => b.geometry.dispose()), [shell]);
  const pieceDraws = useMemo(() => scenePieceDraws(scene), [scene]);
  const frame = useFrameControl();
  useEffect(() => frame?.materialsChanged(), [frame, shell, pieceDraws]);
  useEffect(() => frame?.castersChanged(), [frame, shell, pieceDraws, visibility]);
  const shown = (group: PieceDraw['group']) => !visibility || groupShown(group, scene, visibility);
  const replaced = useReplacedPieces(scene);
  const press = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  const seen = useRef<Event | undefined>(undefined);
  const once = (e: ThreeEvent<PointerEvent>) => {
    if (seen.current === e.nativeEvent) return false;
    seen.current = e.nativeEvent;
    return true;
  };
  const onShell = pieces?.onSelectRoom
    ? {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          if (!once(e)) return;
          press.current =
            e.button === 0 && onCanvas(e.nativeEvent)
              ? { id: e.pointerId, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY }
              : undefined;
        },
        onPointerUp: (e: ThreeEvent<PointerEvent>) => {
          if (!once(e)) return;
          const p = press.current;
          press.current = undefined;
          const moved = p && Math.hypot(e.nativeEvent.clientX - p.x, e.nativeEvent.clientY - p.y);
          if (!p || p.id !== e.pointerId || moved === undefined || moved > CLICK_SLOP) return;
          const hit = new Raycaster(e.ray.origin, e.ray.direction)
            .intersectObject(e.eventObject, true)
            .find((h) => 'isMesh' in h.object && drawn(h.object));
          if (hit) pieces.onSelectRoom?.([hit.point.x, hit.point.y, hit.point.z]);
        },
      }
    : undefined;
  const materials = frame?.finishes ?? finishMaterials('phone');
  useEffect(() => {
    if (!frame) return;
    for (const b of shell) {
      if (!visibility || groupShown(b.group, scene, visibility)) {
        frame.finishShown(b.finish, b.texture);
      }
    }
  }, [frame, shell, scene, visibility]);
  return (
    <Pieces.Provider value={pieces}>
      <group {...onShell}>
        {shell.map((b) => (
          <mesh
            key={b.key}
            geometry={b.geometry}
            material={materials.material(b.finish, b.material, undefined, b.texture)}
            visible={shown(b.group)}
            castShadow={b.castShadow}
            receiveShadow={b.receiveShadow}
            dispose={null}
          />
        ))}
        {pieceDraws.map((p) => (
          <Piece key={p.id} piece={p} shown={shown(p.group) && !replaced.has(p.id)} />
        ))}
      </group>
    </Pieces.Provider>
  );
}

import { finishes } from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo } from 'react';
import { inScope } from '../scope/scope';
import {
  AlwaysDepth,
  AlwaysStencilFunc,
  BackSide,
  DecrementWrapStencilOp,
  DoubleSide,
  FrontSide,
  IncrementWrapStencilOp,
  KeepStencilOp,
  LessEqualDepth,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  Plane,
  ZeroStencilOp,
  type Material,
  type MeshStandardMaterial,
  type Side,
  type Vector3,
  type WebGLRenderer,
} from 'three';
import type { HomeScene } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { groupShown, linearRgb, type PlacementDraw } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import { useFrameControl } from '../scene/Frame';
import {
  CAP_FINISH,
  capQuad,
  capSolids,
  furnitureItems,
  homeItems,
  type CapKind,
  type CapSolids,
} from './caps';
import { sectionPlane, type NamedView } from './named';
import { SECTION_PLANES } from '../finishes/planes';
import { shareSurface } from '../finishes/surface';

const ORDER: Record<CapKind, { count: number; quad: number }> = {
  soil: { count: 1, quad: 2 },
  dark: { count: 3, quad: 4 },
};
const CUT_REST_MS = 250;

const counting = (side: Side) =>
  new MeshBasicMaterial({
    side,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilFunc: AlwaysStencilFunc,
    stencilFail: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    stencilZFail: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    stencilZPass: side === BackSide ? IncrementWrapStencilOp : DecrementWrapStencilOp,
    clippingPlanes: SECTION_PLANES,
  });

class Cut {
  private readonly plane = new Plane();

  move([x, y, z]: Vec3, constant: number) {
    this.plane.normal.set(x, y, z);
    this.plane.constant = constant;
  }

  on(renderer: WebGLRenderer) {
    SECTION_PLANES.push(this.plane);
    renderer.localClippingEnabled = true;
  }

  cutAway(point: Vector3): boolean {
    return this.plane.distanceToPoint(point) < 0;
  }

  off(renderer: WebGLRenderer) {
    const at = SECTION_PLANES.indexOf(this.plane);
    if (at >= 0) SECTION_PLANES.splice(at, 1);
    renderer.localClippingEnabled = SECTION_PLANES.length > 0;
  }
}

let countingMaterials: { back: Material; front: Material } | undefined;
const counters = () =>
  (countingMaterials ??= { back: counting(BackSide), front: counting(FrontSide) });

const clearCount = (renderer: WebGLRenderer) => renderer.clearStencil();

export function SectionCut({
  scene,
  view,
  visibility,
  furniture,
}: {
  scene: HomeScene;
  view: Extract<NamedView, { kind: 'section' }>;
  visibility: Visibility;
  furniture: readonly PlacementDraw[];
}) {
  const frame = useFrameControl();
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const cut = useMemo(() => new Cut(), []);
  const { normal, constant } = sectionPlane(scene, view);
  const [nx, ny, nz] = normal;

  const place = useEffectEvent(() => cut.move([nx, ny, nz], constant));
  useLayoutEffect(() => {
    place();
    cut.on(gl);
    frame?.useStencil();
    frame?.materialsChanged();
    frame?.castersChanged();
    return () => {
      cut.off(gl);
      frame?.materialsChanged();
      frame?.castersChanged();
    };
  }, [cut, gl, frame]);
  useEffect(() => {
    cut.move([nx, ny, nz], constant);
    frame?.castersChanged();
    frame?.governor.setMoving('cut', true);
    invalidate();
    return inScope((scope) => {
      scope.after(CUT_REST_MS, () => frame?.governor.setMoving('cut', false));
      scope.onEnd(() => frame?.governor.setMoving('cut', false));
    });
  }, [cut, nx, ny, nz, constant, frame, invalidate]);

  const home = useMemo(() => capSolids(homeItems(scene)), [scene]);
  const placed = useMemo(() => capSolids(furnitureItems(furniture)), [furniture]);
  useEffect(() => () => home.forEach((s) => s.geometry.dispose()), [home]);
  useEffect(() => () => placed.forEach((s) => s.geometry.dispose()), [placed]);

  const caps = useMemo(() => {
    const cap = (kind: CapKind) => {
      const source = frame?.finishes.material(CAP_FINISH[kind]);
      if (!source) return undefined;
      const material = source.clone();
      shareSurface(source, material);
      material.side = DoubleSide;
      material.clippingPlanes = null;
      material.stencilWrite = true;
      material.stencilFunc = NotEqualStencilFunc;
      material.stencilRef = 0;
      material.stencilFail = KeepStencilOp;
      material.stencilZFail = ZeroStencilOp;
      material.stencilZPass = ZeroStencilOp;
      return { kind, source, material };
    };
    return [cap('soil'), cap('dark')].filter((c) => c !== undefined);
  }, [frame]);
  useEffect(() => () => caps.forEach((c) => c.material.dispose()), [caps]);
  useEffect(() => {
    for (const c of caps) frame?.finishShown(CAP_FINISH[c.kind]);
  }, [caps, frame]);

  const quads = useMemo(
    () =>
      caps.map((c) => ({
        ...c,
        geometry: capQuad(
          { normal: [nx, ny, nz], constant },
          scene.bounds,
          linearRgb(finishes.get(CAP_FINISH[c.kind])?.tint ?? '#ffffff'),
        ),
      })),
    [caps, scene, nx, ny, nz, constant],
  );
  useEffect(() => () => quads.forEach((q) => q.geometry.dispose()), [quads]);

  const counted = (s: CapSolids, material: Material, side: string) => (
    <mesh
      key={`${s.key}|${side}`}
      geometry={s.geometry}
      material={material}
      visible={!s.group || groupShown(s.group, scene, visibility)}
      renderOrder={ORDER[s.cap].count}
      frustumCulled={false}
      dispose={null}
    />
  );
  return (
    <group>
      {[...home, ...placed].flatMap((s) => [
        counted(s, counters().back, 'back'),
        counted(s, counters().front, 'front'),
      ])}
      {quads.map((q) => (
        <mesh
          key={q.kind}
          geometry={q.geometry}
          material={q.material}
          renderOrder={ORDER[q.kind].quad}
          onBeforeRender={(_renderer, _scene, camera) => {
            syncMaps(q.source, q.material);
            q.material.depthFunc = cut.cutAway(camera.position) ? AlwaysDepth : LessEqualDepth;
          }}
          onAfterRender={clearCount}
          dispose={null}
        />
      ))}
    </group>
  );
}

function syncMaps(from: MeshStandardMaterial, to: MeshStandardMaterial) {
  to.map = from.map;
  to.normalMap = from.normalMap;
  to.roughnessMap = from.roughnessMap;
  shareSurface(from, to);
}

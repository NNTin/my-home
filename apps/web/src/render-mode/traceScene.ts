import { customTextureKey, finishes, type CustomTexture } from '@my-home/shared';
import {
  Box3,
  DirectionalLight,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PointLight,
  Scene,
  SpotLight,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import type {} from 'three-gpu-pathtracer/webgpu';
import type { Vec3 } from '../geom/types';
import {
  groupShown,
  linearRgb,
  PART_FINISH,
  partItems,
  scenePieceDraws,
  shellItems,
  transform,
  wallSolidItems,
  type DrawItem,
  type DrawMaterial,
} from '../builder/drawList';
import type { FinishMaterials } from '../finishes/materials';
import { untinted } from '../finishes/surface';
import {
  lampRooms,
  lampsShown,
  roomsSwitchedOn,
  sceneEmitters,
  type Emitter,
} from '../lighting/lamps';
import { rigBackdrop, type BackdropColors } from '../lighting/rig';
import { batchMaterial, batches, shapeGeometry } from '../scene/batches';
import { distanceFor } from '../scene/Scene';
import type { FrameRequest } from '../placements/focus';
import { ceilingLightsSplit } from '../scene/ceilingLights';
import { capped, furnitureItems } from '../views/caps';
import { CAP_FINISH, type CapKind } from '../finishes/sectionMaterials';
import { stageGround } from '../views/Stage';
import type { TraceInputs } from '../views/traceInputs';
import { capGeometry, clipGeometry, sectionLoops } from './cut';
import type { CutPlane } from '../views/traceInputs';
import { studioEquirect } from './studio';

export interface TraceMesh {
  key: string;
  geometry: BufferGeometry;
  finish: string;
  texture?: CustomTexture;
  material: DrawMaterial | undefined;
  castShadow: boolean;
}

const CAP_LIFT = 0.001;

const matrix = new Matrix4();
const box = new Box3();

function straddles(geometry: BufferGeometry, { normal: [nx, ny, nz], constant }: CutPlane) {
  geometry.computeBoundingBox();
  box.copy(geometry.boundingBox!);
  const near =
    Math.min(nx * box.min.x, nx * box.max.x) +
    Math.min(ny * box.min.y, ny * box.max.y) +
    Math.min(nz * box.min.z, nz * box.max.z);
  const far =
    Math.max(nx * box.min.x, nx * box.max.x) +
    Math.max(ny * box.min.y, ny * box.max.y) +
    Math.max(nz * box.min.z, nz * box.max.z);
  return near + constant < 0 && far + constant > 0;
}

export function shownItems(
  inputs: Pick<
    TraceInputs,
    'scene' | 'placements' | 'visibility' | 'planColours' | 'ceilingLights' | 'lightsOff'
  >,
): { drawn: DrawItem[]; solids: DrawItem[] } {
  const { scene, visibility } = inputs;
  const shown = (item: DrawItem) => groupShown(item.group, scene, visibility);
  const home = [
    ...shellItems(scene, { planColours: inputs.planColours }),
    ...scenePieceDraws(scene).flatMap((p) =>
      partItems(p.parts, p.id, p.group, transform(p.position, p.rotationY, p.rotationX)),
    ),
  ].filter(shown);
  const { drawn: placements } = ceilingLightsSplit(inputs.placements, inputs.ceilingLights ?? true);
  const placed = furnitureItems(
    lampsShown(placements, lampRooms(scene), inputs.lightsOff ?? new Set()),
  );
  return {
    drawn: [...home, ...placed],
    solids: [...home, ...wallSolidItems(scene).filter(shown), ...placed].filter(capped),
  };
}

function caps(solids: readonly DrawItem[], plane: CutPlane): TraceMesh[] {
  const loops: Record<CapKind, Vec3[][][]> = { soil: [], dark: [] };
  for (const item of solids) {
    const geometry = shapeGeometry(item.shape).applyMatrix4(matrix.fromArray(item.matrix));
    if (straddles(geometry, plane)) {
      const found = sectionLoops(geometry, plane);
      if (found.length > 0) loops[item.finish === CAP_FINISH.soil ? 'soil' : 'dark'].push(found);
    }
    geometry.dispose();
  }
  return (['soil', 'dark'] as const).flatMap((kind): TraceMesh[] => {
    const finish = CAP_FINISH[kind];
    const geometry = capGeometry(
      loops[kind],
      plane,
      linearRgb(finishes.get(finish)?.tint ?? '#ffffff'),
      kind === 'dark' ? CAP_LIFT : 0,
    );
    return geometry
      ? [{ key: `cap:${kind}`, geometry, finish, material: undefined, castShadow: true }]
      : [];
  });
}

export function traceMeshes(
  inputs: Pick<
    TraceInputs,
    | 'scene'
    | 'placements'
    | 'visibility'
    | 'planColours'
    | 'ceilingLights'
    | 'plane'
    | 'ground'
    | 'rig'
  >,
): TraceMesh[] {
  const { plane } = inputs;
  const { drawn, solids } = shownItems(inputs);
  const meshes: TraceMesh[] = batches(drawn).map((b) => ({
    key: b.key,
    geometry: b.geometry,
    finish: b.finish,
    ...(b.texture && { texture: b.texture }),
    material: b.material,
    castShadow: b.castShadow,
  }));
  if (inputs.ground) {
    const { place, geometry } = stageGround(inputs.scene, inputs.rig.backdrop);
    meshes.push({
      key: 'ground',
      geometry: geometry.translate(...place.center),
      finish: PART_FINISH,
      material: { transparent: true, depthWrite: false },
      castShadow: false,
    });
  }
  if (!plane) return meshes;
  const cut = meshes.flatMap((mesh): TraceMesh[] => {
    const geometry = clipGeometry(mesh.geometry, plane);
    if (geometry !== mesh.geometry) mesh.geometry.dispose();
    return geometry ? [{ ...mesh, geometry }] : [];
  });
  return [...cut, ...caps(solids, plane)];
}

export interface TraceFinish {
  finish: string;
  texture?: CustomTexture;
}

export const traceFinishes = (meshes: readonly TraceMesh[]): TraceFinish[] => [
  ...new Map(
    meshes
      .filter((m) => m.finish !== PART_FINISH || m.texture)
      .map((m): [string, TraceFinish] => [
        `${m.finish}|${m.texture ? customTextureKey(m.texture) : ''}`,
        { finish: m.finish, ...(m.texture && { texture: m.texture }) },
      ]),
  ).values(),
];

export function whenTexturesArrived(
  materials: FinishMaterials,
  used: readonly TraceFinish[],
): Promise<void> {
  const { textures } = materials;
  for (const { finish, texture } of used) {
    textures.request(finish);
    if (texture) textures.requestCustom(texture);
  }
  return new Promise((resolve) => {
    if (textures.unsettled === 0) return resolve();
    const stop = textures.subscribe(() => {
      if (textures.unsettled > 0) return;
      stop();
      resolve();
    });
  });
}

const SUN_DISTANCE = 39;

export const backdropCss = ({ top, bottom }: BackdropColors): string =>
  top === bottom ? top : `linear-gradient(${top}, ${bottom})`;

export function paintBackdrop(context: CanvasRenderingContext2D, { top, bottom }: BackdropColors) {
  const { width, height } = context.canvas;
  if (top === bottom) context.fillStyle = top;
  else {
    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    context.fillStyle = gradient;
  }
  context.fillRect(0, 0, width, height);
}

export interface TraceScene {
  scene: Scene;
  meshes: number;
  triangles: number;
  lamps: number;
  backdrop: string;
  backdropColors: BackdropColors;
  exposure: number;
  dispose(): void;
}

export function traceCopy(source: Material): Material {
  const copy = source.clone();
  copy.clippingPlanes = null;
  if ('envMap' in copy) Object.assign(copy, { envMap: null, envMapIntensity: 1 });
  if (untinted(source)) copy.vertexColors = false;
  return copy;
}

export function buildTraceScene(inputs: TraceInputs, meshes = traceMeshes(inputs)): TraceScene {
  const { rig, materials } = inputs;
  const scene = new Scene();
  const copies = new Map<string, Material>();
  const materialOf = (mesh: TraceMesh): Material => {
    const source =
      mesh.finish === PART_FINISH && !mesh.texture
        ? batchMaterial(mesh.material)
        : materials.material(mesh.finish, mesh.material, undefined, mesh.texture);
    let copy = copies.get(source.uuid);
    if (!copy) {
      copy = traceCopy(source);
      copies.set(source.uuid, copy);
    }
    return copy;
  };
  let triangles = 0;
  for (const mesh of meshes) {
    const traced = new Mesh(mesh.geometry, materialOf(mesh));
    traced.visibleToShadowRays = mesh.castShadow;
    scene.add(traced);
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
  }

  const sun = new DirectionalLight(rig.sun.color, rig.sun.intensity);
  const [x, y, z] = rig.sun.direction;
  const scale = SUN_DISTANCE / (Math.hypot(x, y, z) || 1);
  sun.position.set(x * scale, y * scale, z * scale);
  scene.add(sun, sun.target);

  const emitters = rig.lamps.on
    ? roomsSwitchedOn(
        sceneEmitters(inputs.placements, lampRooms(inputs.scene)),
        inputs.lightsOff ?? new Set(),
      )
    : [];
  const lamps: (PointLight | SpotLight)[] = [];
  for (const emitter of emitters) {
    const lamp = tracedLamp(emitter, rig.lamps.intensity);
    lamps.push(lamp);
    scene.add(lamp);
    if (lamp instanceof SpotLight) scene.add(lamp.target);
  }

  const environment: Texture = studioEquirect();
  scene.environment = environment;
  scene.environmentIntensity = rig.environment;
  scene.background = null;
  scene.updateMatrixWorld(true);

  const colors = rigBackdrop(rig, inputs.eye);
  return {
    scene,
    meshes: meshes.length,
    triangles,
    lamps: emitters.length,
    backdrop: backdropCss(colors),
    backdropColors: colors,
    exposure: rig.exposure,
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const copy of copies.values()) copy.dispose();
      environment.dispose();
      sun.dispose();
      for (const lamp of lamps) lamp.dispose();
    },
  };
}

export function tracedLamp(emitter: Emitter, factor: number): PointLight | SpotLight {
  const intensity = emitter.intensity * factor;
  const { beam } = emitter;
  const lamp = beam
    ? new SpotLight(
        emitter.color,
        intensity,
        emitter.range,
        beam.outer,
        1 - beam.inner / beam.outer,
        2,
      )
    : new PointLight(emitter.color, intensity, emitter.range, 2);
  lamp.position.set(...emitter.position);
  if (lamp instanceof SpotLight) {
    const [x, y, z] = emitter.position;
    lamp.target.position.set(x, y - 1, z);
  }
  return lamp;
}

export function frameCamera(frame: FrameRequest, aspect: number, fallbackFov = 45) {
  const fov = frame.fov ?? fallbackFov;
  const distance = distanceFor(frame, fov, aspect);
  const camera = new PerspectiveCamera(fov, aspect, 0.1, 500);
  const [cx, cy, cz] = frame.center;
  const [fx, fy, fz] = frame.from;
  camera.position.set(cx + fx * distance, cy + fy * distance, cz + fz * distance);
  camera.lookAt(cx, cy, cz);
  camera.updateMatrixWorld(true);
  return camera;
}

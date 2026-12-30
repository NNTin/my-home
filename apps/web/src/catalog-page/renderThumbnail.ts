import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { PART_FINISH, partItems } from '../builder/drawList';
import { partShape } from '../builder/partShape';
import type { Part } from '../catalog/types';
import { finishMaterials } from '../finishes/materials';
import { createScope } from '../scope/scope';
import { batches, shapeGeometry } from '../scene/batches';

export const THUMBNAIL_SIZE = 256;

const FOV = 30;
const VIEW = new Vector3(0.9, 0.7, 1.6).normalize();

export type ThumbnailCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface ThumbnailSurface {
  canvas(): ThumbnailCanvas;
  texturesNeeded?: boolean;
}

const pageSurface: ThumbnailSurface = { canvas: () => document.createElement('canvas') };

let renderer: { gl: WebGLRenderer; canvas: ThumbnailCanvas } | undefined;

function getRenderer(surface: ThumbnailSurface) {
  if (renderer) return renderer;
  const canvas = surface.canvas();
  const created = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  created.setPixelRatio(1);
  created.setSize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, false);
  created.setClearColor(0x000000, 0);
  created.toneMapping = ACESFilmicToneMapping;
  const made = { gl: created, canvas };
  canvas.addEventListener('webglcontextlost', () => {
    if (renderer === made) renderer = undefined;
  });
  renderer = made;
  return made;
}

function png(canvas: ThumbnailCanvas): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/png' });
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The thumbnail could not be read'))),
      'image/png',
    ),
  );
}

function partMesh(part: Part): Mesh {
  const settings = Object.fromEntries(
    Object.entries(part.material ?? {}).filter(
      ([key, value]) => value !== undefined && key !== 'castShadow' && key !== 'receiveShadow',
    ),
  );
  const { shape, closed } = partShape(part);
  const mesh = new Mesh(
    shapeGeometry(shape),
    new MeshStandardMaterial({
      color: part.color,
      ...settings,
      ...(!closed && { side: DoubleSide }),
    }),
  );
  mesh.position.set(...part.center);
  mesh.rotation.set(part.rotationX ?? 0, part.rotationY, 0, 'YXZ');
  if (part.shape === 'cylinder') mesh.scale.set(1, 1, part.size[2] / part.size[0]);
  return mesh;
}

const TEXTURE_WAIT_MS = 10_000;

async function finishMeshes(parts: readonly Part[], needed: boolean): Promise<Mesh[]> {
  const items = partItems(parts, '', { kind: 'placement', id: '' }).filter(
    (item) => item.finish !== PART_FINISH,
  );
  if (items.length === 0) return [];
  const set = finishMaterials('phone');
  for (const item of items) set.textures.request(item.finish);
  if (set.textures.pending > 0) {
    const wait = createScope();
    await new Promise<void>((resolve) => {
      const done = () => {
        wait.end();
        resolve();
      };
      wait.after(TEXTURE_WAIT_MS, done);
      wait.onEnd(set.textures.subscribe(() => set.textures.pending === 0 && done()));
    });
  }
  if (needed && items.some((item) => !set.textures.complete(item.finish)))
    throw new Error('A finish texture of the thumbnail could not be loaded');
  return batches(items).map((b) => new Mesh(b.geometry, set.material(b.finish, b.material)));
}

export async function renderThumbnail(
  parts: readonly Part[],
  surface: ThumbnailSurface = pageSurface,
): Promise<Blob> {
  const { gl, canvas } = getRenderer(surface);
  const scene = new Scene();
  const meshes = parts.filter((p) => p.material?.finish === undefined).map(partMesh);
  const finished = await finishMeshes(parts, surface.texturesNeeded ?? false);
  scene.add(...meshes, ...finished);
  scene.add(new AmbientLight(0xffffff, 1.1));
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);

  const sphere = new Box3().setFromObject(scene).getBoundingSphere(new Sphere());
  const radius = Math.max(sphere.radius, 0.05);
  const distance = (radius / Math.sin(((FOV / 2) * Math.PI) / 180)) * 1.08;
  const camera = new PerspectiveCamera(FOV, 1, distance / 100, distance * 4);
  camera.position.copy(sphere.center).addScaledVector(VIEW, distance);
  camera.lookAt(sphere.center);

  try {
    gl.render(scene, camera);
    return await png(canvas);
  } finally {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
    }
    for (const mesh of finished) mesh.geometry.dispose();
  }
}

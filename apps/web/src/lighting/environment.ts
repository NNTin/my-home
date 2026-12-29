import {
  BackSide,
  type Color,
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CubeCamera,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  type SphericalHarmonics3,
  Vector3,
  type Texture,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { Vec3 } from '../geom/types';
import { cubeIrradiance } from './cubeIrradiance';
import { skyScene, type Sky } from './sky';

export interface StudioPanel {
  position: [number, number, number];
  size: [number, number, number];
  radiance: number;
}

const ROOM = 10;
const WALL_RADIANCE = 0.55;
const FLOOR_RADIANCE = 0.3;

export const STUDIO_PANELS: readonly StudioPanel[] = [
  { position: [0, ROOM - 0.1, 0], size: [14, 0.1, 14], radiance: 2.2 },
  { position: [ROOM - 0.1, 1, 0], size: [0.1, 7, 10], radiance: 1.1 },
  { position: [-ROOM + 0.1, 1, 0], size: [0.1, 7, 10], radiance: 1.1 },
  { position: [0, 1, ROOM - 0.1], size: [10, 7, 0.1], radiance: 1.1 },
  { position: [0, 1, -ROOM + 0.1], size: [10, 7, 0.1], radiance: 1.1 },
];

const lit = (radiance: number) => {
  const material = new MeshBasicMaterial({ vertexColors: true });
  material.color.setScalar(radiance);
  return material;
};

export function studioScene(): Scene {
  const scene = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const white = new Float32Array(box.getAttribute('position').count * 3).fill(1);
  box.setAttribute('color', new BufferAttribute(white, 3));
  const room = new Mesh(box, lit(WALL_RADIANCE));
  room.material.side = BackSide;
  room.scale.setScalar(ROOM * 2);
  scene.add(room);
  const floor = new Mesh(box, lit(FLOOR_RADIANCE));
  floor.position.set(0, -ROOM + 0.05, 0);
  floor.scale.set(ROOM * 2, 0.1, ROOM * 2);
  scene.add(floor);
  for (const panel of STUDIO_PANELS) {
    const mesh = new Mesh(box, lit(panel.radiance));
    mesh.position.set(...panel.position);
    mesh.scale.set(...panel.size);
    scene.add(mesh);
  }
  return scene;
}

const BLUR = 0.04;

function disposeScene(scene: Scene) {
  const geometries = new Set<BufferGeometry>();
  scene.traverse((object) => {
    const mesh = object as Mesh<BufferGeometry, MeshBasicMaterial>;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    mesh.material.dispose();
  });
  for (const geometry of geometries) geometry.dispose();
}

function prefiltered(generator: PMREMGenerator, scene: Scene): WebGLRenderTarget {
  const target = generator.fromScene(scene, BLUR);
  disposeScene(scene);
  return target;
}

function once(renderer: WebGLRenderer, scene: Scene): WebGLRenderTarget {
  const generator = new PMREMGenerator(renderer);
  const target = prefiltered(generator, scene);
  generator.dispose();
  return target;
}

export const skyEnvironment = (renderer: WebGLRenderer, sky: Sky): WebGLRenderTarget =>
  once(renderer, skyScene(sky));

export const REFLECTION_SIZE = 256;

const ROOM_NEAR = 0.05;
const ROOM_FAR = 60;

export const PROBE_SIZE = 64;

const UNREADABLE = 'a half-float capture cannot be read back here';

export interface SceneEnvironment {
  studio: Texture;
  room(scene: Scene, at: Vec3, background: Color): WebGLRenderTarget;
  irradiance(scene: Scene, at: Vec3, background: Color): Promise<SphericalHarmonics3>;
  dispose(): void;
}

function capturing<T>(renderer: WebGLRenderer, scene: Scene, background: Color, draw: () => T): T {
  const shown = scene.background;
  const { shadowMap } = renderer;
  const { autoUpdate, needsUpdate } = shadowMap;
  scene.background = background;
  shadowMap.autoUpdate = false;
  shadowMap.needsUpdate = false;
  try {
    return draw();
  } finally {
    scene.background = shown;
    shadowMap.autoUpdate = autoUpdate;
    shadowMap.needsUpdate = needsUpdate;
  }
}

export function sceneEnvironment(renderer: WebGLRenderer): SceneEnvironment {
  const generator = new PMREMGenerator(renderer);
  const studio = prefiltered(generator, studioScene());
  return {
    studio: studio.texture,
    room: (scene, at, background) =>
      capturing(renderer, scene, background, () =>
        generator.fromScene(scene, 0, ROOM_NEAR, ROOM_FAR, {
          size: REFLECTION_SIZE,
          position: new Vector3(...at),
        }),
      ),
    async irradiance(scene, at, background) {
      if (!renderer.capabilities.textureTypeReadable(HalfFloatType)) throw new Error(UNREADABLE);
      const target = new WebGLCubeRenderTarget(PROBE_SIZE, { type: HalfFloatType });
      const camera = new CubeCamera(ROOM_NEAR, ROOM_FAR, target);
      camera.position.set(...at);
      try {
        capturing(renderer, scene, background, () => camera.update(renderer, scene));
        return await cubeIrradiance(PROBE_SIZE, (face, into) =>
          renderer.readRenderTargetPixelsAsync(target, 0, 0, PROBE_SIZE, PROBE_SIZE, into, face),
        );
      } finally {
        target.dispose();
      }
    },
    dispose() {
      studio.dispose();
      generator.dispose();
    },
  };
}

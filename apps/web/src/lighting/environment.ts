import {
  BackSide,
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';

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
  const material = new MeshBasicMaterial();
  material.color.setScalar(radiance);
  return material;
};

export function studioScene(): Scene {
  const scene = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const room = new Mesh(box, lit(WALL_RADIANCE));
  (room.material as MeshBasicMaterial).side = BackSide;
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

export function studioEnvironment(renderer: WebGLRenderer): WebGLRenderTarget {
  const generator = new PMREMGenerator(renderer);
  const scene = studioScene();
  const target = generator.fromScene(scene, BLUR);
  generator.dispose();
  const geometries = new Set<BoxGeometry>();
  scene.traverse((object) => {
    const mesh = object as Mesh<BoxGeometry, MeshBasicMaterial>;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    mesh.material.dispose();
  });
  for (const geometry of geometries) geometry.dispose();
  return target;
}

import {
  AlwaysStencilFunc,
  MeshBasicMaterial,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
} from 'three';
import { chunkLoaded } from '../published/states';

chunkLoaded('depthPrepass');

export const DEPTH_PREPASS = 'depth-prepass';

interface Drawable extends Object3D {
  isMesh?: boolean;
  material?: Material | Material[];
}

interface Shaded extends Material {
  alphaMap?: unknown;
  displacementMap?: unknown;
  wireframe?: boolean;
  isShaderMaterial?: boolean;
}

const tufts = (object: Object3D) =>
  (object.userData as { perfGroup?: string }).perfGroup === 'tufts';

export function drawsDepthFirst(material: Material): boolean {
  const m = material as Shaded;
  return (
    m.visible &&
    !m.transparent &&
    m.depthWrite &&
    m.depthTest &&
    m.colorWrite &&
    m.alphaTest === 0 &&
    !m.alphaToCoverage &&
    !m.alphaMap &&
    !m.displacementMap &&
    !m.wireframe &&
    !m.isShaderMaterial &&
    !(m.stencilWrite || m.stencilFunc !== AlwaysStencilFunc)
  );
}

export const inPrepass = (object: Object3D): boolean =>
  (object as Drawable).isMesh === true && !tufts(object);

export interface Renderer {
  autoClear: boolean;
  autoClearColor: boolean;
  autoClearDepth: boolean;
  autoClearStencil: boolean;
  shadowMap: { autoUpdate: boolean; needsUpdate: boolean };
  render(scene: Scene, camera: Camera): void;
}

const noop = () => {};

export class DepthPrepass {
  private readonly made = new WeakMap<Material, MeshBasicMaterial>();
  private readonly all = new Set<MeshBasicMaterial>();
  private readonly hidden = new MeshBasicMaterial({ name: DEPTH_PREPASS, visible: false });

  depthOf(material: Material): MeshBasicMaterial {
    if (!drawsDepthFirst(material)) return this.hidden;
    let depth = this.made.get(material);
    if (!depth) {
      depth = new MeshBasicMaterial({ name: DEPTH_PREPASS, colorWrite: false, fog: false });
      this.made.set(material, depth);
      this.all.add(depth);
    }
    const planes = material.clippingPlanes;
    if (
      depth.side !== material.side ||
      (depth.clippingPlanes?.length ?? 0) !== (planes?.length ?? 0)
    )
      depth.needsUpdate = true;
    depth.side = material.side;
    depth.clippingPlanes = planes;
    depth.clipIntersection = material.clipIntersection;
    depth.depthFunc = material.depthFunc;
    depth.polygonOffset = material.polygonOffset;
    depth.polygonOffsetFactor = material.polygonOffsetFactor;
    depth.polygonOffsetUnits = material.polygonOffsetUnits;
    return depth;
  }

  private swapped(scene: Scene): () => void {
    const swaps: [Drawable, Material | Material[]][] = [];
    scene.traverse((object: Drawable) => {
      const { material } = object;
      if (!material) return;
      swaps.push([object, material]);
      const depth = (m: Material) => (inPrepass(object) ? this.depthOf(m) : this.hidden);
      object.material = Array.isArray(material) ? material.map(depth) : depth(material);
    });
    return () => {
      for (const [object, material] of swaps) object.material = material;
    };
  }

  depthOnly(renderer: Renderer, scene: Scene, camera: Camera) {
    const kept = {
      before: scene.onBeforeRender,
      after: scene.onAfterRender,
      background: scene.background,
      shadowAuto: renderer.shadowMap.autoUpdate,
      shadowNeeds: renderer.shadowMap.needsUpdate,
    };
    const restore = this.swapped(scene);
    try {
      scene.onBeforeRender = noop;
      scene.onAfterRender = noop;
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      renderer.render(scene, camera);
    } finally {
      restore();
      scene.onBeforeRender = kept.before;
      scene.onAfterRender = kept.after;
      scene.background = kept.background;
      renderer.shadowMap.autoUpdate = kept.shadowAuto;
      renderer.shadowMap.needsUpdate = kept.shadowNeeds;
    }
  }

  draw(renderer: Renderer, scene: Scene, camera: Camera) {
    this.depthOnly(renderer, scene, camera);
    const kept = {
      autoClear: renderer.autoClear,
      depth: renderer.autoClearDepth,
      stencil: renderer.autoClearStencil,
      color: renderer.autoClearColor,
    };
    renderer.autoClear = true;
    renderer.autoClearColor = true;
    renderer.autoClearDepth = false;
    renderer.autoClearStencil = false;
    try {
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = kept.autoClear;
      renderer.autoClearColor = kept.color;
      renderer.autoClearDepth = kept.depth;
      renderer.autoClearStencil = kept.stencil;
    }
  }

  dispose() {
    for (const material of this.all) material.dispose();
    this.all.clear();
    this.hidden.dispose();
  }
}

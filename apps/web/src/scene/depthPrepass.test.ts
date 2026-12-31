import {
  AdditiveBlending,
  AlwaysStencilFunc,
  BackSide,
  BoxGeometry,
  DoubleSide,
  EqualStencilFunc,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Scene,
  ShaderMaterial,
  Vector3,
  type Material,
} from 'three';
import { describe, expect, it } from 'vitest';
import { DEPTH_PREPASS, DepthPrepass, drawsDepthFirst, type Renderer } from './depthPrepass';

const box = new BoxGeometry();
const section = [new Plane(new Vector3(0, -1, 0), 2)];

function house() {
  const scene = new Scene();
  const wall = new Mesh(box, new MeshStandardMaterial({ name: 'wall', clippingPlanes: section }));
  const sofa = new Mesh(box, new MeshStandardMaterial({ name: 'sofa', side: DoubleSide }));
  const glass = new Mesh(
    box,
    new MeshStandardMaterial({ name: 'glass', transparent: true, opacity: 0.3 }),
  );
  const halo = new Mesh(
    box,
    new ShaderMaterial({
      name: 'halo',
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  const tufts = new InstancedMesh(box, new MeshStandardMaterial({ name: 'tufts' }), 4);
  tufts.userData = { perfGroup: 'tufts' };
  const cap = new Mesh(
    box,
    new MeshBasicMaterial({ name: 'cap', stencilWrite: true, stencilFunc: EqualStencilFunc }),
  );
  scene.add(wall, sofa, glass, halo, tufts, cap);
  return { scene, wall, sofa, glass, halo, tufts, cap };
}

interface Seen {
  materials: Map<string, Material>;
  clears: { color: boolean; depth: boolean; stencil: boolean; auto: boolean };
  shadows: boolean;
  hook: Scene['onBeforeRender'];
}

function stub(scene: Scene) {
  const passes: Seen[] = [];
  const renderer: Renderer = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    autoClearStencil: true,
    shadowMap: { autoUpdate: false, needsUpdate: true },
    render(drawn) {
      const materials = new Map<string, Material>();
      drawn.traverse((object) => {
        const { material } = object as Mesh;
        if (material && !Array.isArray(material)) materials.set(object.uuid, material);
      });
      passes.push({
        materials,
        clears: {
          auto: renderer.autoClear,
          color: renderer.autoClearColor,
          depth: renderer.autoClearDepth,
          stencil: renderer.autoClearStencil,
        },
        shadows: renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate,
        hook: drawn.onBeforeRender,
      });
    },
  };
  return { renderer, passes, scene };
}

const drawn = (material: Material) => material.visible;

function materialIn(pass: Seen | undefined, id: string): Material {
  const material = pass?.materials.get(id);
  if (!material) throw new Error(`the pass drew no material for ${id}`);
  return material;
}

describe('the depth pre-pass', () => {
  it('draws the opaque meshes that write depth, never translucent ones, tufts, halos or stencil writers', () => {
    const h = house();
    const { renderer, passes } = stub(h.scene);
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    const [depth] = passes;
    const of = (mesh: Mesh) => materialIn(depth, mesh.uuid);
    expect(drawn(of(h.wall))).toBe(true);
    expect(drawn(of(h.sofa))).toBe(true);
    for (const left of [h.glass, h.halo, h.tufts, h.cap]) expect(drawn(of(left))).toBe(false);
    expect(of(h.wall).name).toBe(DEPTH_PREPASS);
  });

  it('writes no colour during the pass, and the scene has its own materials after', () => {
    const h = house();
    const own = new Map(
      [h.wall, h.sofa, h.glass, h.halo, h.tufts, h.cap].map((m) => [m.uuid, m.material]),
    );
    const { renderer, passes } = stub(h.scene);
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    const [depth, colour] = passes;
    expect(materialIn(depth, h.wall.uuid).colorWrite).toBe(false);
    expect(materialIn(depth, h.wall.uuid).depthWrite).toBe(true);
    for (const [id, material] of own) expect(colour?.materials.get(id)).toBe(material);
    expect((h.wall.material as Material).colorWrite).toBe(true);
  });

  it('keeps the clipping planes and the sides of the scene', () => {
    const h = house();
    const { renderer, passes } = stub(h.scene);
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    const [depth] = passes;
    expect(materialIn(depth, h.wall.uuid).clippingPlanes).toBe(section);
    expect(materialIn(depth, h.sofa.uuid).side).toBe(DoubleSide);
    (h.sofa.material as Material).side = BackSide;
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    expect(materialIn(passes[2], h.sofa.uuid).side).toBe(BackSide);
  });

  it('clears once: the colour pass keeps the depth and the stencil, then the renderer clears as before', () => {
    const h = house();
    const { renderer, passes } = stub(h.scene);
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    const [depth, colour] = passes;
    expect(depth?.clears).toEqual({ auto: true, color: true, depth: true, stencil: true });
    expect(colour?.clears).toEqual({ auto: true, color: true, depth: false, stencil: false });
    expect(renderer).toMatchObject({ autoClearDepth: true, autoClearStencil: true });
  });

  it('leaves the shadow maps and the scene hooks to the colour pass', () => {
    const h = house();
    const hook: Scene['onBeforeRender'] = () => {};
    h.scene.onBeforeRender = hook;
    const { renderer, passes } = stub(h.scene);
    new DepthPrepass().draw(renderer, h.scene, new PerspectiveCamera());
    expect(passes.map((p) => p.shadows)).toEqual([false, true]);
    expect(passes.map((p) => p.hook === hook)).toEqual([false, true]);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
    expect(h.scene.onBeforeRender).toBe(hook);
  });

  it('takes no material that cuts out or moves its pixels', () => {
    expect(drawsDepthFirst(new MeshStandardMaterial())).toBe(true);
    expect(drawsDepthFirst(new MeshStandardMaterial({ alphaTest: 0.5 }))).toBe(false);
    expect(drawsDepthFirst(new MeshStandardMaterial({ wireframe: true }))).toBe(false);
    expect(drawsDepthFirst(new MeshStandardMaterial({ colorWrite: false }))).toBe(false);
    expect(drawsDepthFirst(new MeshBasicMaterial({ stencilFunc: AlwaysStencilFunc }))).toBe(true);
  });
});

import { HomeModel, HomeSeed } from '@my-home/shared';
import {
  Color,
  DirectionalLight,
  Mesh,
  PointLight,
  SpotLight,
  Texture,
  type MeshStandardMaterial,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import { FinishMaterials } from '../finishes/materials';
import { FinishTextures } from '../finishes/textures';
import { furnitureViews } from '../scene/furnitureViews';
import { CAP_FINISH } from '../finishes/sectionMaterials';
import { viewFrame } from '../views/named';
import { lampRooms, sceneEmitters } from '../lighting/lamps';
import { gateSettings, gateViews, viewInputs, type GateInputs } from './gate';
import {
  buildTraceScene,
  frameCamera,
  tracedLamp,
  shownItems,
  traceCopy,
  traceFinishes,
  traceMeshes,
  whenTexturesArrived,
} from './traceScene';

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));
const scene = buildHome(model);
const ctx = createContext(model, furniture, defaultSettings);
const items = seed.placements.map((p) => ({
  id: p.id,
  typeId: p.typeId,
  name: p.name,
  levelId: p.levelId,
  position: p.position,
  rotationY: p.rotationY,
  ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
  ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
  params: { ...p.params },
}));
const materials = () =>
  new FinishMaterials(
    new FinishTextures(
      'desktop',
      () => Promise.resolve(new Texture()),
      (path) => path,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      () => false,
    ),
  );
const inputs = (): GateInputs => ({
  scene,
  furnitureFor: (v: Visibility) => furnitureViews(ctx, items, scene, v),
  planColours: false,
  materials: materials(),
});
const views = gateViews(scene);
const named = (kind: string) => views.find((v) => v.kind === kind)!;

describe('the scene render mode traces', () => {
  it('measures the three fixed views', () => {
    expect(views.map((v) => v.kind)).toEqual(['cutaway', 'section', 'eye']);
  });

  it('measures some of them when the address names them', () => {
    const { views: only } = gateSettings('?render=measure&views=eye,section,nonsense');
    expect(only).toEqual(['eye', 'section']);
    expect(gateViews(scene, only).map((v) => v.kind)).toEqual(['section', 'eye']);
    expect(gateSettings('?render=measure').views).toEqual([]);
  });

  it("is the viewer's batches of what the view shows, and the ground", () => {
    const cutaway = traceMeshes(viewInputs(inputs(), named('cutaway')));
    const whole = traceMeshes(viewInputs(inputs(), named('eye')));
    expect(cutaway.length).toBeGreaterThan(50);
    expect(whole.length).toBeGreaterThan(cutaway.length);
    expect(cutaway.some((m) => m.key.startsWith('roof'))).toBe(false);
    expect(whole.some((m) => m.key.startsWith('roof'))).toBe(true);
    expect(cutaway.filter((m) => m.key === 'ground')).toHaveLength(1);
    expect(cutaway.some((m) => m.key.startsWith('cap:'))).toBe(false);
    for (const mesh of cutaway) {
      expect(mesh.geometry.getAttribute('position').count).toBeGreaterThan(0);
      expect(mesh.geometry.getAttribute('color')).toBeDefined();
    }
  });

  it('cuts a section for real: nothing is left in front of the plane, and the cut is capped', () => {
    const traced = viewInputs(inputs(), named('section'));
    const { normal, constant } = traced.plane!;
    const meshes = traceMeshes(traced);
    const uncut = traceMeshes({ ...traced, plane: undefined });
    const triangles = (list: typeof meshes) =>
      list.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    expect(triangles(meshes)).toBeLessThan(triangles(uncut));
    for (const mesh of meshes) {
      const position = mesh.geometry.getAttribute('position');
      const allowed = mesh.key.startsWith('cap:') ? -0.0011 : -1e-4;
      for (let i = 0; i < position.count; i++) {
        const d =
          normal[0] * position.getX(i) +
          normal[1] * position.getY(i) +
          normal[2] * position.getZ(i) +
          constant;
        expect(d).toBeGreaterThan(allowed);
      }
    }
    const caps = meshes.filter((m) => m.key.startsWith('cap:'));
    expect(caps.map((m) => m.finish).sort()).toEqual([CAP_FINISH.dark, CAP_FINISH.soil].sort());
    const dark = caps.find((m) => m.finish === CAP_FINISH.dark)!;
    expect(dark.geometry.index!.count / 3).toBeGreaterThan(50);
  });

  it('waits for the textures of its finishes', async () => {
    const set = materials();
    const used = traceFinishes(traceMeshes(viewInputs(inputs(), named('eye'))));
    expect(used).toContainEqual({ finish: 'tile.oak-look' });
    expect(used).not.toContainEqual({ finish: 'part' });
    await whenTexturesArrived(set, used);
    expect(set.textures.pending).toBe(0);
    expect(set.textures.maps('tile.oak-look').color).toBeDefined();
    await whenTexturesArrived(set, used);
  });

  it('is lit by the rig: the sun, every lamp that is drawn, the studio', () => {
    const traced = viewInputs(inputs(), named('eye'));
    const built = buildTraceScene(traced);
    const suns = built.scene.children.filter((c) => c instanceof DirectionalLight);
    const lamps = built.scene.children.filter(
      (c) => c instanceof PointLight || c instanceof SpotLight,
    );
    expect(suns).toHaveLength(1);
    expect((suns[0] as DirectionalLight).intensity).toBe(traced.rig.sun.intensity);
    expect(lamps.length).toBeGreaterThan(0);
    const emitters = sceneEmitters(traced.placements, lampRooms(traced.scene));
    expect(built.lamps).toBe(emitters.length);
    expect(
      lamps.map((lamp) => ({
        decay: lamp.decay,
        color: lamp.color,
        distance: lamp.distance,
        intensity: lamp.intensity,
        position: lamp.position.toArray(),
      })),
    ).toEqual(
      emitters.map((emitter) => ({
        decay: 2,
        color: new Color(emitter.color),
        distance: emitter.range,
        intensity: emitter.intensity * traced.rig.lamps.intensity,
        position: emitter.position,
      })),
    );
    expect(lamps.map((lamp) => lamp instanceof SpotLight)).toEqual(
      emitters.map((emitter) => emitter.beam !== undefined),
    );
    expect(lamps.some((lamp) => lamp instanceof SpotLight)).toBe(true);
    expect(lamps.some((lamp) => lamp instanceof PointLight)).toBe(true);
    expect(built.scene.environment).toBeDefined();
    expect(built.scene.environmentIntensity).toBe(traced.rig.environment);
    expect(built.scene.background).toBeNull();
    expect(built.backdrop).toContain('linear-gradient');
    expect(built.meshes).toBe(built.scene.children.filter((c) => c instanceof Mesh).length);
    expect(built.triangles).toBeGreaterThan(20000);
    built.dispose();
  });

  it('traces a beamed lamp as a spot straight down with the beam’s fall-off, and one without as a point', () => {
    const beam = { inner: Math.PI / 6, outer: (7 * Math.PI) / 18, residual: 0.05 };
    const base = { id: 'l', color: '#ffffff', range: 4 };
    const spot = tracedLamp({ ...base, position: [1, 2.25, 3], intensity: 65, beam }, 0.5);
    expect(spot).toBeInstanceOf(SpotLight);
    if (!(spot instanceof SpotLight)) return;
    expect([spot.intensity, spot.distance, spot.decay]).toEqual([32.5, 4, 2]);
    expect(spot.angle).toBe(beam.outer);
    expect(Math.cos(spot.angle * (1 - spot.penumbra))).toBeCloseTo(Math.cos(beam.inner), 12);
    expect(spot.target.position.clone().sub(spot.position).toArray()).toEqual([0, -1, 0]);
    const point = tracedLamp({ ...base, position: [1, 2.25, 3], intensity: 65 }, 0.5);
    expect(point).toBeInstanceOf(PointLight);
    expect(point.position.toArray()).toEqual([1, 2.25, 3]);
  });

  it('leaves out the lamps of a room whose lights are switched off, and only those', () => {
    const traced = viewInputs(inputs(), named('eye'));
    const emitters = sceneEmitters(traced.placements, lampRooms(traced.scene));
    const roomId = emitters.find((e) => e.roomId !== undefined)!.roomId!;
    const inRoom = emitters.filter((e) => e.roomId === roomId).length;
    const all = buildTraceScene(traced);
    const off = buildTraceScene({ ...traced, lightsOff: new Set([roomId]) });
    const lit = buildTraceScene({ ...traced, lightsOff: new Set() });
    expect(inRoom).toBeGreaterThan(0);
    expect(all.lamps).toBe(emitters.length);
    expect(off.lamps).toBe(all.lamps - inRoom);
    expect(
      off.scene.children.filter((c) => c instanceof PointLight || c instanceof SpotLight),
    ).toHaveLength(off.lamps);
    expect(lit.lamps).toBe(all.lamps);
    for (const built of [all, off, lit]) built.dispose();
  });

  it('takes the glow off the lamps of a room whose lights are switched off, and keeps the others lit', () => {
    const traced = viewInputs(inputs(), named('eye'));
    const emitters = sceneEmitters(traced.placements, lampRooms(traced.scene));
    const roomId = emitters.find((e) => e.roomId !== undefined)?.roomId ?? '';
    const inRoom = new Set(emitters.filter((e) => e.roomId === roomId).map((e) => e.id));
    const glowing = (lightsOff: ReadonlySet<string>) =>
      new Set(
        shownItems({ ...traced, lightsOff }).drawn.flatMap((item) =>
          item.material?.emissive !== undefined && item.piece !== undefined ? [item.piece] : [],
        ),
      );
    const lit = glowing(new Set());
    const off = glowing(new Set([roomId]));
    expect([...inRoom].filter((id) => lit.has(id)).length).toBeGreaterThan(0);
    expect([...inRoom].filter((id) => off.has(id))).toEqual([]);
    expect([...lit].filter((id) => !inRoom.has(id))).toEqual([...off]);
  });

  it('leaves the ceiling lights out of the picture while they are hidden, and keeps their light', () => {
    const traced = viewInputs(inputs(), named('eye'));
    const lights = new Set(
      traced.placements
        .filter((p) => p.mounting === 'ceiling' && (p.emitters?.length ?? 0) > 0)
        .map((p) => p.id),
    );
    const pieces = (ceilingLights: boolean) =>
      new Set(shownItems({ ...traced, ceilingLights }).drawn.flatMap((i) => i.piece ?? []));
    expect(lights.size).toBeGreaterThan(0);
    expect([...lights].every((id) => pieces(true).has(id))).toBe(true);
    expect([...lights].filter((id) => pieces(false).has(id))).toEqual([]);
    expect([...pieces(true)].filter((id) => !lights.has(id))).toEqual([...pieces(false)]);
    const shown = buildTraceScene({ ...traced, ceilingLights: true });
    const hidden = buildTraceScene({ ...traced, ceilingLights: false });
    const lamps = (built: typeof shown) =>
      built.scene.children.flatMap((c) =>
        c instanceof PointLight ? [[c.position.toArray(), c.color.getHex(), c.intensity]] : [],
      );
    expect(hidden.lamps).toBe(shown.lamps);
    expect(lamps(hidden)).toEqual(lamps(shown));
    expect(hidden.triangles).toBeLessThan(shown.triangles);
    for (const built of [shown, hidden]) built.dispose();
  });

  it("draws with copies of the viewer's materials, a shadow flag on each mesh", () => {
    const traced = viewInputs(inputs(), named('cutaway'));
    traced.materials.setOutdoorMap(new Texture());
    const built = buildTraceScene(traced);
    traced.materials.setOutdoorMap(null);
    const meshes = built.scene.children.filter((c): c is Mesh => c instanceof Mesh);
    const used = new Set(meshes.map((m) => m.material as MeshStandardMaterial));
    expect(used.size).toBeLessThan(60);
    const viewers = traced.materials.material('paint.plain');
    for (const material of used) {
      expect(material).not.toBe(viewers);
      expect(material.vertexColors).toBe(true);
      expect(material.clippingPlanes).toBeNull();
      expect(material.envMap).toBeNull();
    }
    for (const mesh of meshes) expect(typeof mesh.visibleToShadowRays).toBe('boolean');
    expect(built.backdrop).toBe('#ffffff');
    built.dispose();
  });

  it('stands the camera where the viewer stands it', () => {
    const cutaway = frameCamera(viewFrame(scene, named('cutaway')), 16 / 9);
    expect(cutaway.fov).toBe(20);
    expect(cutaway.aspect).toBeCloseTo(16 / 9, 6);
    expect(cutaway.position.x).toBeGreaterThan(0);
    expect(cutaway.position.y).toBeGreaterThan(10);
    const eye = frameCamera(viewFrame(scene, named('eye')), 16 / 9);
    expect(eye.fov).toBe(70);
    const frame = viewFrame(scene, named('eye'));
    expect(
      eye.position.distanceTo({
        x: frame.center[0],
        y: frame.center[1],
        z: frame.center[2],
      }),
    ).toBeCloseTo(0.1, 5);
  });
});

describe('a traced copy of a material with a texture from the image store', () => {
  const OAK = { imageId: 'ai-11111111-1111-4111-8111-111111111111', metres: 0.6 } as const;
  const arrived = async (transparent: boolean) => {
    const textures = new FinishTextures(
      'desktop',
      () => new Promise<Texture>(() => {}),
      (path) => `/assets/${path}`,
      1000,
      () => Promise.resolve(new Texture()),
      undefined,
      undefined,
      undefined,
      () => true,
    );
    const materials = new FinishMaterials(textures);
    const material = materials.material('paint.plain', { transparent }, undefined, OAK);
    const before = traceCopy(material);
    textures.requestCustom(OAK);
    await vi.waitFor(() => expect(textures.custom(OAK)).toBeDefined());
    return { before, after: traceCopy(material) };
  };

  it('draws the texture untinted: the tracer reads the vertex colours of the copy', async () => {
    const { before, after } = await arrived(false);
    expect(before.vertexColors).toBe(true);
    expect(after.vertexColors).toBe(false);
  });

  it('keeps the vertex colours of a see-through one: they hold its opacity', async () => {
    const { after } = await arrived(true);
    expect(after.vertexColors).toBe(true);
  });
});

describe('a trace that starts before the store has said which textures it serves', () => {
  const OAK = { imageId: 'ai-22222222-2222-4222-8222-222222222222', metres: 0.6 } as const;
  const settle = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const traced = (serves: boolean) => {
    let answer: (served: boolean) => void = () => undefined;
    const textures = new FinishTextures(
      'desktop',
      () => Promise.resolve(new Texture()),
      (path) => `/assets/${path}`,
      1000,
      () => Promise.resolve(new Texture()),
      undefined,
      undefined,
      undefined,
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    const trace = {
      textures,
      done: false,
      answer: () => answer(serves),
      waiting: Promise.resolve(),
    };
    trace.waiting = (async () => {
      await whenTexturesArrived(new FinishMaterials(textures), [
        { finish: 'paint.plain', texture: OAK },
      ]);
      trace.done = true;
    })();
    return trace;
  };

  it('waits for the answer and then for the texture', async () => {
    const trace = traced(true);
    await settle();
    expect(trace.done).toBe(false);
    expect(trace.textures.pending).toBe(0);
    trace.answer();
    await trace.waiting;
    expect(trace.textures.custom(OAK)).toBeDefined();
  });

  it('goes on with the plain finish once the store does not serve it', async () => {
    const trace = traced(false);
    await settle();
    expect(trace.done).toBe(false);
    trace.answer();
    await trace.waiting;
    expect(trace.textures.custom(OAK)).toBeUndefined();
  });
});

import { BackSide, Color, Raycaster, Vector3, type Mesh, type MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { studioScene } from './environment';
import { rigFor, type LightRig } from './rig';
import { irradiance, skyKey, skyOf, skyRadiance, skyScene, STUDIO_IRRADIANCE } from './sky';

const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);

const rig = (sun: Partial<LightRig['sun']> = {}, skyLight = 1): LightRig => {
  const base = rigFor({ kind: 'eye' });
  return { ...base, sun: { ...base.sun, ...sun }, skyLight };
};

const noon = rig({ direction: [0.2, 1, 0.3] });
const evening = rig({ direction: [1, 0.12, 0], color: '#ffc084', intensity: 0.8 });

const warmth = (c: Color) => c.r / c.b;
const at = (sky: ReturnType<typeof skyOf>, x: number, y: number, z: number) =>
  skyRadiance(sky, new Vector3(x, y, z).normalize());

function studioRadiance(): (direction: Vector3) => Color {
  const scene = studioScene();
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  const origin = new Vector3();
  return (direction) => {
    ray.set(origin, direction);
    const hit = ray.intersectObjects(scene.children, false)[0];
    const material = hit && ((hit.object as Mesh).material as MeshBasicMaterial);
    return new Color(material ? material.color : 0x000000);
  };
}

describe('the sky outside', () => {
  it('is bluer overhead than at the horizon, and the ground below it takes the sun’s colour', () => {
    const sky = skyOf(noon);
    expect(warmth(at(sky, 0, 1, 0))).toBeLessThan(warmth(at(sky, -1, 0.01, -1)));
    const ground = at(sky, -1, -1, 0);
    expect(warmth(skyRadiance(skyOf(evening), new Vector3(-1, -1, 0).normalize()))).toBeGreaterThan(
      warmth(ground),
    );
  });

  it('glows warm toward a low sun and stays cool away from it', () => {
    const sky = skyOf(evening);
    expect(warmth(at(sky, 1, 0.12, 0))).toBeGreaterThan(warmth(at(sky, -1, 0.12, 0)));
    expect(at(sky, 1, 0.12, 0).r).toBeGreaterThan(at(sky, -1, 0.12, 0).r);
  });

  it('lights a surface facing up as the studio does, which the studio’s own panels give', () => {
    const studio = studioRadiance();
    expect(irradiance(studio, UP) / STUDIO_IRRADIANCE.up).toBeCloseTo(1, 1);
    expect(irradiance(studio, SIDE) / STUDIO_IRRADIANCE.side).toBeCloseTo(1, 1);
    for (const shown of [noon, evening, rig({ intensity: 0.1, color: '#b2c9ff' }, 0)]) {
      const sky = skyOf(shown);
      const radiance = (direction: Vector3) => skyRadiance(sky, direction);
      expect(irradiance(radiance, UP) / STUDIO_IRRADIANCE.up).toBeCloseTo(1, 6);
      const side = irradiance(radiance, SIDE);
      expect(side).toBeGreaterThan(0.25 * STUDIO_IRRADIANCE.side);
      expect(side).toBeLessThan(STUDIO_IRRADIANCE.up);
    }
  });

  it('keys the same light alike and another time of day otherwise', () => {
    expect(skyKey(skyOf(noon))).toBe(skyKey(skyOf(rig({ direction: [0.2, 1, 0.3] }))));
    expect(skyKey(skyOf(noon))).toBe(skyKey(skyOf(rig({ direction: [0.2, 1.001, 0.3] }))));
    expect(skyKey(skyOf(noon))).not.toBe(skyKey(skyOf(evening)));
    expect(skyKey(skyOf(noon))).not.toBe(skyKey(skyOf(rig({ direction: [0.2, 1, 0.3] }, 0.5))));
  });

  it('is drawn as a sphere seen from inside, coloured by its radiance', () => {
    const sky = skyOf(evening);
    const scene = skyScene(sky);
    const [mesh] = scene.children as Mesh[];
    if (!mesh) throw new Error('the sky is a mesh');
    expect(scene.children).toHaveLength(1);
    const material = mesh.material as MeshBasicMaterial;
    expect(material.side).toBe(BackSide);
    expect(material.vertexColors).toBe(true);
    const positions = mesh.geometry.getAttribute('position');
    const colors = mesh.geometry.getAttribute('color');
    expect(colors.count).toBe(positions.count);
    const i = Math.floor(positions.count / 3);
    const expected = skyRadiance(sky, new Vector3().fromBufferAttribute(positions, i).normalize());
    expect(new Color().fromBufferAttribute(colors, i).toArray()).toEqual(
      expected.toArray().map((v) => Math.fround(v)),
    );
  });
});

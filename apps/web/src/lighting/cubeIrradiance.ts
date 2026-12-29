import { DataUtils, SphericalHarmonics3, Vector3 } from 'three';

export type ReadFace = (face: number, into: Uint16Array) => Promise<unknown>;

const FLIP = -1;

const basis = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const coord = new Vector3();
const dir = new Vector3();

function texel(face: number, col: number, row: number): Vector3 {
  switch (face) {
    case 0:
      return coord.set(-FLIP, row, col * FLIP);
    case 1:
      return coord.set(FLIP, row, -col * FLIP);
    case 2:
      return coord.set(col, 1, -row);
    case 3:
      return coord.set(col, -1, row);
    case 4:
      return coord.set(col, row, 1);
    default:
      return coord.set(-col, row, -1);
  }
}

function projected(size: number, faces: readonly Uint16Array[]): SphericalHarmonics3 {
  const sh = new SphericalHarmonics3();
  const { coefficients } = sh;
  const step = 2 / size;
  let total = 0;
  faces.forEach((data, face) => {
    for (let i = 0; i < data.length; i += 4) {
      const pixel = i / 4;
      const col = (1 - ((pixel % size) + 0.5) * step) * FLIP;
      const row = 1 - (Math.floor(pixel / size) + 0.5) * step;
      const at = texel(face, col, row);
      const lengthSq = at.lengthSq();
      const weight = 4 / (Math.sqrt(lengthSq) * lengthSq);
      total += weight;
      SphericalHarmonics3.getBasisAt(dir.copy(at).normalize(), basis);
      const r = DataUtils.fromHalfFloat(data[i] ?? 0) * weight;
      const g = DataUtils.fromHalfFloat(data[i + 1] ?? 0) * weight;
      const b = DataUtils.fromHalfFloat(data[i + 2] ?? 0) * weight;
      coefficients.forEach((c, j) => {
        const y = basis[j] ?? 0;
        c.x += y * r;
        c.y += y * g;
        c.z += y * b;
      });
    }
  });
  const norm = (4 * Math.PI) / total;
  for (const c of coefficients) c.multiplyScalar(norm);
  return sh;
}

export async function cubeIrradiance(size: number, read: ReadFace): Promise<SphericalHarmonics3> {
  const faces = Array.from({ length: 6 }, () => new Uint16Array(size * size * 4));
  await Promise.all(faces.map((into, face) => read(face, into)));
  return projected(size, faces);
}

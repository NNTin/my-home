import type { DrawItem } from '../builder/drawList';
import type { DrawShape } from '../builder/partShape';
import type { UvFrame } from '../builder/types';
import type { Vec2, Vec3 } from '../geom/types';
import { at, placeVertices, type RawShape } from './rawShapes';

type Project = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => Vec2;

export const boxProjection: Project = (px, py, pz, nx, ny, nz) => {
  const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
  if (ay >= ax && ay >= az) return [px, pz];
  return ax >= az ? [pz, py] : [px, py];
};

export const planar = ({ origin: [ox, oy, oz], u, v }: UvFrame): Project => {
  const cross: Vec3 = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const length = Math.hypot(...cross) || 1;
  const w: Vec3 = [cross[0] / length, cross[1] / length, cross[2] / length];
  const along = (a: Vec3, x: number, y: number, z: number) => x * a[0] + y * a[1] + z * a[2];
  return (px, py, pz, nx, ny, nz) => {
    const [x, y, z] = [px - ox, py - oy, pz - oz];
    const [pu, pv, pw] = [along(u, x, y, z), along(v, x, y, z), along(w, x, y, z)];
    if (Math.abs(along(w, nx, ny, nz)) >= 0.5) return [pu, pv];
    return Math.abs(along(u, nx, ny, nz)) >= Math.abs(along(v, nx, ny, nz)) ? [pw, pv] : [pu, pw];
  };
};

function projectUvs(
  position: Float32Array,
  normal: Float32Array,
  uv: Float32Array,
  start: number,
  count: number,
  project: Project,
) {
  for (let i = start; i < start + count; i++) {
    const k = i * 3;
    const [u, v] = project(
      at(position, k),
      at(position, k + 1),
      at(position, k + 2),
      at(normal, k),
      at(normal, k + 1),
      at(normal, k + 2),
    );
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
}

const projectsInWorld = (shape: DrawShape) => shape.kind === 'prism' || shape.kind === 'surface';

export function placeWithUvs(
  item: DrawItem,
  raw: RawShape,
  {
    position,
    normal,
    uv,
  }: { position: Float32Array; normal: Float32Array; uv: Float32Array | undefined },
  v: number,
) {
  const count = raw.vertices;
  const own = raw.uv;
  const local = !own && !item.uv && !projectsInWorld(item.shape);
  if (uv && own) for (let k = 0; k < count * 2; k++) uv[v * 2 + k] = at(own, k);
  if (uv && local) projectUvs(position, normal, uv, v, count, boxProjection);
  placeVertices(position, normal, v, count, item.matrix);
  if (uv && !local && !own) {
    projectUvs(position, normal, uv, v, count, item.uv ? planar(item.uv) : boxProjection);
  }
}

import { customTextureOf, formatCm, type ParamValues } from '@my-home/shared';
import type { Vec2, Vec3 } from '../geom/types';
import type { DimensionLine, Part, PartMaterial, PartRole } from './types';

export const box = (
  center: Vec3,
  size: Vec3,
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part => ({
  shape: 'box',
  center,
  size,
  rotationY: 0,
  color,
  role,
  ...(material && { material }),
});

export const cylinder = (
  center: Vec3,
  diameter: number,
  height: number,
  color: string,
  role: PartRole,
  depth = diameter,
): Part => ({
  shape: 'cylinder',
  center,
  size: [diameter, height, depth],
  rotationY: 0,
  color,
  role,
});

export const roundedBox = (
  center: Vec3,
  size: Vec3,
  radius: number,
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part => ({
  ...box(center, size, color, role, material),
  shape: 'roundedBox',
  radius: Math.max(0, Math.min(radius, ...size.map((s) => s / 2))),
});

const span = (values: number[]) => {
  const [min, max] = [Math.min(...values), Math.max(...values)];
  return { middle: (min + max) / 2, size: max - min };
};

export function sheet(
  rows: readonly (readonly Vec3[])[],
  uvs: readonly (readonly Vec2[])[],
  color: string,
  role: PartRole,
  material?: PartMaterial,
  backlight?: readonly (readonly number[])[],
): Part {
  const all = rows.flat();
  const axis = (i: 0 | 1 | 2) => span(all.map((p) => p[i]));
  const [x, y, z] = [axis(0), axis(1), axis(2)];
  const thin = (n: number) => Math.max(n, 1e-3);
  return {
    shape: 'sheet',
    center: [x.middle, y.middle, z.middle],
    size: [thin(x.size), thin(y.size), thin(z.size)],
    columns: rows[0]?.length ?? 0,
    points: all.map(([px, py, pz]) => [px - x.middle, py - y.middle, pz - z.middle]),
    uvs: uvs.flat().map(([u, v]) => [u, v]),
    ...(backlight && { backlight: backlight.flat() }),
    rotationY: 0,
    color,
    role,
    ...(material && { material }),
  };
}

export function extrude(
  origin: Vec3,
  outline: Vec2[],
  depth: number,
  color: string,
  role: PartRole,
  rotationY = 0,
  material?: PartMaterial,
): Part {
  const x = span(outline.map((p) => p[0]));
  const y = span(outline.map((p) => p[1]));
  return {
    shape: 'extrude',
    center: [
      origin[0] + x.middle * Math.cos(rotationY),
      origin[1] + y.middle,
      origin[2] - x.middle * Math.sin(rotationY),
    ],
    size: [x.size, y.size, depth],
    profile: outline.map(([px, py]) => [px - x.middle, py - y.middle]),
    rotationY,
    color,
    role,
    ...(material && { material }),
  };
}

export function lathe(
  origin: Vec3,
  profile: Vec2[],
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part {
  if (import.meta.env.DEV && profile.some((p) => p[0] < 0))
    console.warn('lathe: a negative radius is drawn as 0', profile);
  const radii = profile.map((p) => Math.max(0, p[0]));
  const y = span(profile.map((p) => p[1]));
  const diameter = 2 * Math.max(...radii);
  return {
    shape: 'lathe',
    center: [origin[0], origin[1] + y.middle, origin[2]],
    size: [diameter, y.size, diameter],
    profile: profile.map(([, py], i) => [radii[i]!, py - y.middle]),
    rotationY: 0,
    color,
    role,
    ...(material && { material }),
  };
}

export const rod = (
  center: Vec3,
  diameter: number,
  length: number,
  color: string,
  role: PartRole,
  along: 'x' | 'z' = 'x',
  material?: PartMaterial,
): Part => ({
  ...cylinder(center, diameter, length, color, role),
  rotationX: Math.PI / 2,
  rotationY: along === 'x' ? Math.PI / 2 : 0,
  ...(material && { material }),
});

export const plank = (
  center: Vec3,
  [length, thickness, depth]: Vec3,
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part => ({
  ...box(center, [depth, thickness, length], color, role, material),
  rotationY: Math.PI / 2,
});

export const arc = ([cx, cy]: Vec2, radius: number, from: number, to: number, steps = 3): Vec2[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
  });

export const roundedRect = (width: number, height: number, radius: number): Vec2[] =>
  [0, 1, 2, 3].flatMap((q) =>
    arc(
      [(q % 3 ? -1 : 1) * (width / 2 - radius), (q < 2 ? 1 : -1) * (height / 2 - radius)],
      radius,
      (q * Math.PI) / 2,
      ((q + 1) * Math.PI) / 2,
    ),
  );

function square(part: Part): Part {
  if (part.rotationX || part.rotationY % Math.PI !== 0)
    throw new Error('A join places a part that is neither turned nor tilted: its size is its box.');
  return part;
}

const along = (axis: 0 | 1 | 2, side: 1 | -1) => (part: Part) =>
  square(part).center[axis] + (side * part.size[axis]) / 2;

export const topOf = along(1, 1);
export const bottomOf = along(1, -1);
export const frontOf = along(2, 1);
export const backOf = along(2, -1);

const moved = (part: Part, axis: 0 | 1 | 2, to: number): Part => {
  const center: Vec3 = [...square(part).center];
  center[axis] = to;
  return { ...part, center };
};

export const onTopOf = (base: Part | number, part: Part): Part =>
  moved(part, 1, (typeof base === 'number' ? base : topOf(base)) + part.size[1] / 2);

export const under = (above: Part | number, part: Part): Part =>
  moved(part, 1, (typeof above === 'number' ? above : bottomOf(above)) - part.size[1] / 2);

export const inFrontOf = (back: Part | number, part: Part): Part =>
  moved(part, 2, (typeof back === 'number' ? back : frontOf(back)) + part.size[2] / 2);

export const behind = (ahead: Part | number, part: Part): Part =>
  moved(part, 2, (typeof ahead === 'number' ? ahead : backOf(ahead)) - part.size[2] / 2);

export function leaningBack(part: Part, lean: number, top: number, back: number): Part {
  const [, length, thickness] = square(part).size;
  const [sin, cos] = [Math.sin(lean), Math.cos(lean)];
  return tilted(
    {
      ...part,
      center: [
        part.center[0],
        top - (length / 2) * cos - (thickness / 2) * sin,
        back + (length / 2) * sin + (thickness / 2) * cos,
      ],
    },
    -lean,
  );
}

export function endUnder(top: number, from: number, rake: number, gauge: number): number {
  let end = top - gauge / 2;
  for (let i = 0; i < 6; i++)
    end = top - ((gauge / 2) * Math.abs(rake)) / Math.hypot(rake, end - from);
  return end;
}

export function strip(path: Vec2[], gauge: number): Vec2[] {
  const normals = path.slice(1).map(([x, y], i): Vec2 => {
    const [dx, dy] = [x - path[i]![0], y - path[i]![1]];
    const length = Math.hypot(dx, dy);
    return [-dy / length, dx / length];
  });
  const side = (half: number) =>
    path.map(([x, y], i): Vec2 => {
      const a = normals[Math.max(0, i - 1)]!;
      const b = normals[Math.min(i, normals.length - 1)]!;
      const [mx, my] = [a[0] + b[0], a[1] + b[1]];
      const k = half / (mx * a[0] + my * a[1]);
      return [x + mx * k, y + my * k];
    });
  return [...side(gauge / 2), ...side(-gauge / 2).reverse()];
}

export const slab = (
  center: Vec3,
  [width, thickness, depth]: Vec3,
  radius: number,
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part =>
  tilted(
    extrude(center, roundedRect(width, depth, radius), thickness, color, role, 0, material),
    Math.PI / 2,
  );

export function upright(
  outline: Vec2[],
  bottom: number,
  top: number,
  color: string,
  role: PartRole,
  material?: PartMaterial,
): Part {
  const x = span(outline.map((p) => p[0]));
  const z = span(outline.map((p) => p[1]));
  return tilted(
    extrude(
      [x.middle, (bottom + top) / 2, z.middle],
      outline.map(([px, pz]): Vec2 => [px - x.middle, pz - z.middle]),
      top - bottom,
      color,
      role,
      0,
      material,
    ),
    Math.PI / 2,
  );
}

export const tilted = (part: Part, angle: number): Part => ({ ...part, rotationX: angle });

export function numberParam(values: ParamValues, key: string): number {
  const value = values[key];
  if (typeof value !== 'number') throw new Error(`Parameter "${key}" is not a number`);
  return value;
}

export function colorParam(values: ParamValues, key: string): string {
  const value = values[key];
  if (typeof value !== 'string') throw new Error(`Parameter "${key}" is not a colour`);
  return value;
}

export function textured(material: PartMaterial, values: ParamValues): PartMaterial {
  const texture = customTextureOf(values);
  return texture ? { ...material, texture } : material;
}

export const dimension = (from: Vec3, to: Vec3, value: number, name?: string): DimensionLine => ({
  from,
  to,
  value,
  label: formatCm(value),
  ...(name && { name }),
});

const OAK = [161, 126, 87];

export function veneerTint(color: string): string | undefined {
  const n = Number.parseInt(color.slice(1), 16);
  const tint = OAK.map((mean, i) => Math.round((((n >> (16 - 8 * i)) & 0xff) * 255) / mean));
  if (tint.some((channel) => channel > 255)) return undefined;
  return `#${tint.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

export function shade(color: string, amount: number) {
  const n = Number.parseInt(color.slice(1), 16);
  const target = amount < 0 ? 0 : 255;
  const t = Math.abs(amount);
  const channel = (shift: number) => {
    const c = (n >> shift) & 0xff;
    return Math.round(c + (target - c) * t);
  };
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`;
}

const PRISM_SIDES = 6;
const PRISM_REACH = Math.sqrt(
  (2 * Math.PI) / (PRISM_SIDES * Math.sin((2 * Math.PI) / PRISM_SIDES)),
);

function prismOf(part: Part): Part {
  const [rx, ry] = [(part.size[0] / 2) * PRISM_REACH, (part.size[2] / 2) * PRISM_REACH];
  return {
    shape: 'extrude',
    center: part.center,
    size: [part.size[0], part.size[2], part.size[1]],
    profile: Array.from({ length: PRISM_SIDES }, (_, k): Vec2 => {
      const a = (k / PRISM_SIDES) * 2 * Math.PI;
      return [rx * Math.cos(a), ry * Math.sin(a)];
    }),
    rotationY: part.rotationY,
    rotationX: (part.rotationX ?? 0) + Math.PI / 2,
    color: part.color,
    role: part.role,
    ...(part.material && { material: part.material }),
  };
}

export function lowPoly(parts: readonly Part[], { details = true } = {}): Part[] {
  return parts.flatMap((part): Part[] => {
    if (part.material?.castShadow === false || (!details && part.role === 'detail')) return [];
    if (part.shape === 'roundedBox') {
      const { center, size, color, role, rotationY, rotationX, material, loose, uv } = part;
      return [
        {
          shape: 'box',
          center,
          size,
          color,
          role,
          rotationY,
          ...(rotationX !== undefined && { rotationX }),
          ...(material && { material }),
          ...(loose && { loose }),
          ...(uv && { uv }),
        },
      ];
    }
    if (part.shape === 'cylinder' || part.shape === 'lathe') return [prismOf(part)];
    return [part];
  });
}

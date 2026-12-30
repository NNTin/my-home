import type { Vec2 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { colorParam, dimension, lathe, rod, shade } from '../../parts';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../../furniture/size';

const HANDLE = 0.025;
const GRIP = 0.025;
const RIB = 0.006;
const RIM = 0.012;
const TAPER = 0.9;
const SEAT = 0.002;

function bodyProfile(radius: number, height: number): Vec2[] {
  const foot = radius * TAPER;
  const at = (y: number): number => foot + ((radius - foot) * y) / height;
  const ribs = [0.12, 0.5].map((share) => share * height);
  return [
    [0, 0],
    [foot, 0],
    [foot, 0],
    ...ribs.flatMap((y): Vec2[] => [
      [at(y - 0.012), y - 0.012],
      [at(y) + RIB, y],
      [at(y + 0.012), y + 0.012],
    ]),
    [radius, height],
    [radius, height],
    [0, height],
  ];
}

function lidProfile(radius: number, rise: number): Vec2[] {
  return [
    [0, 0],
    [radius, 0],
    [radius, 0],
    [radius, RIM],
    [radius, RIM],
    [radius * 0.85, RIM + rise * 0.45],
    [radius * 0.45, RIM + rise * 0.9],
    [0, RIM + rise],
  ];
}

function shapeOf(width: number, height: number) {
  const outer = width / 2;
  const lid = Math.min(0.08, height * 0.15);
  const body = height - lid;
  const handleY = body - 0.08;
  const radius = (outer - HANDLE + SEAT) / (TAPER + ((1 - TAPER) * handleY) / body);
  return { outer, lid, body, handleY, radius };
}

export default definePiece({
  id: 'garden.dustbin',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const metal = shade(color, -0.15);
    const { outer, lid, body, handleY, radius } = shapeOf(w, h);
    const rise = lid - RIM - GRIP;
    return [
      lathe([0, 0, 0], bodyProfile(radius, body), color, 'body', LACQUER),
      lathe([0, body, 0], lidProfile(radius + RIB, rise), shade(color, 0.06), 'detail', LACQUER),
      rod([0, h - GRIP / 2, 0], GRIP, radius * 0.6, metal, 'handle', 'x', LACQUER),
      ...[-1, 1].map((side) =>
        rod([side * (outer - HANDLE / 2), handleY, 0], HANDLE, 0.1, metal, 'handle', 'z', LACQUER),
      ),
    ];
  },
  dimensions: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const { handleY } = shapeOf(w, h);
    return [
      dimension([-w / 2, handleY, 0], [w / 2, handleY, 0], w, 'Diameter'),
      ...roundDimensions(values).filter((line) => line.name === 'Height'),
    ];
  },
});

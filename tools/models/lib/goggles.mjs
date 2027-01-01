import { extrude, moved, roundedBox } from './primitives.mjs';

export const GOGGLE_REGIONS = ['shell', 'lens', 'accent', 'strap'];

function shifted(mesh, [dx, dy, dz]) {
  const positions = mesh.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] += dx;
    positions[i + 1] += dy;
    positions[i + 2] += dz;
  }
  return { ...mesh, positions };
}

function disc(radius, depth, sides) {
  const outline = Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * Math.PI * 2;
    return [radius * Math.cos(angle), -radius * Math.sin(angle)];
  });
  return moved(extrude(outline, -depth / 2, depth / 2), [0, 0, 0], 'z');
}

function band(rx, rz, centreZ, y, height, segments) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let s = 0; s <= segments; s++) {
    const angle = (s / segments) * Math.PI * 2;
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    const normal = [c / rx, 0, n / rz];
    const length = Math.hypot(...normal);
    for (const dy of [-height / 2, height / 2]) {
      positions.push(rx * c, y + dy, centreZ + rz * n);
      normals.push(normal[0] / length, 0, normal[2] / length);
    }
  }
  for (let s = 0; s < segments; s++) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => s * 2 + k);
    indices.push(a, b, c, c, b, d);
  }
  return { positions, normals, indices };
}

function arc(rx, ry, baseY, centreZ, width, segments) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let s = 0; s <= segments; s++) {
    const angle = (s / segments) * Math.PI;
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    const normal = [c / rx, n / ry, 0];
    const length = Math.hypot(...normal);
    for (const dz of [-width / 2, width / 2]) {
      positions.push(rx * c, baseY + ry * n, centreZ + dz);
      normals.push(normal[0] / length, normal[1] / length, 0);
    }
  }
  for (let s = 0; s < segments; s++) {
    const [a, b, c, d] = [0, 1, 2, 3].map((k) => s * 2 + k);
    indices.push(a, c, b, b, c, d);
  }
  return { positions, normals, indices };
}

export function goggleParts({ eyeY, faceZ, halfWidth, headCentreZ, headHalfDepth, topY }) {
  const size = [2 * halfWidth + 0.02, 0.062, 0.07];
  const centreZ = faceZ + 0.018 - size[2] / 2;
  const front = centreZ - size[2] / 2;
  const lensSize = [size[0] - 0.014, size[1] - 0.014, 0.004];
  const parts = [
    { region: 'shell', mesh: shifted(roundedBox(size, 0.014, 2), [0, eyeY, centreZ]) },
    {
      region: 'lens',
      mesh: shifted(roundedBox(lensSize, 0.002, 1), [0, eyeY, front - 0.0015]),
    },
  ];
  const lightZ = front - 0.0045;
  for (const side of [-1, 1]) {
    parts.push({
      region: 'accent',
      mesh: shifted(disc(0.0105, 0.002, 8), [side * 0.034, eyeY - 0.002, lightZ]),
    });
    parts.push({
      region: 'accent',
      mesh: shifted(roundedBox([0.026, 0.0045, 0.002], 0.001, 1), [
        side * 0.034,
        eyeY + 0.0185,
        lightZ,
      ]),
    });
  }
  parts.push({
    region: 'accent',
    mesh: shifted(roundedBox([lensSize[0] * 0.5, 0.003, 0.002], 0.001, 1), [
      0,
      eyeY - lensSize[1] / 2 + 0.005,
      lightZ,
    ]),
  });
  parts.push({
    region: 'strap',
    mesh: band(halfWidth + 0.005, headHalfDepth + 0.005, headCentreZ, eyeY, 0.022, 16),
  });
  parts.push({
    region: 'strap',
    mesh: arc(halfWidth + 0.005, topY + 0.004 - eyeY, eyeY, headCentreZ + 0.01, 0.018, 10),
  });
  return parts;
}

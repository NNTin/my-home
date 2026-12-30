const TAU = Math.PI * 2;

function normalize([x, y, z]) {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

export function lathe(profile, segments) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    const [dr, dy] = [r1 - r0, y1 - y0];
    if (Math.hypot(dr, dy) === 0) continue;
    const [nr, ny] = [dy, -dr].map((value) => value / Math.hypot(dr, dy));
    const start = positions.length / 3;
    for (let s = 0; s <= segments; s++) {
      const angle = (s / segments) * TAU;
      const [c, n] = [Math.cos(angle), Math.sin(angle)];
      positions.push(r0 * n, y0, r0 * c, r1 * n, y1, r1 * c);
      normals.push(nr * n, ny, nr * c, nr * n, ny, nr * c);
    }
    for (let s = 0; s < segments; s++) {
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => start + s * 2 + k);
      if (r0 > 0) indices.push(a, c, b);
      if (r1 > 0) indices.push(b, c, d);
    }
  }
  return { positions, normals, indices };
}

export function extrude(outline, y0, y1) {
  const positions = [];
  const normals = [];
  const indices = [];
  const cap = (y, up) => {
    const start = positions.length / 3;
    const centre = outline.reduce(([sx, sz], [x, z]) => [sx + x, sz + z], [0, 0]);
    positions.push(centre[0] / outline.length, y, centre[1] / outline.length);
    normals.push(0, up, 0);
    for (const [x, z] of outline) {
      positions.push(x, y, z);
      normals.push(0, up, 0);
    }
    for (let i = 0; i < outline.length; i++) {
      const [a, b] = [start + 1 + i, start + 1 + ((i + 1) % outline.length)];
      if (up > 0) indices.push(start, a, b);
      else indices.push(start, b, a);
    }
  };
  cap(y0, -1);
  cap(y1, 1);
  const start = positions.length / 3;
  outline.forEach(([x, z], i) => {
    const [px, pz] = outline[(i + outline.length - 1) % outline.length];
    const [nx, nz] = outline[(i + 1) % outline.length];
    const [ox, , oz] = normalize([nz - pz, 0, -(nx - px)]);
    positions.push(x, y0, z, x, y1, z);
    normals.push(-ox, 0, -oz, -ox, 0, -oz);
  });
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const [a, b, c, d] = [start + i * 2, start + i * 2 + 1, start + j * 2, start + j * 2 + 1];
    indices.push(a, c, b, b, c, d);
  }
  return { positions, normals, indices };
}

export function roundedRect(width, depth, radius, perCorner = 6) {
  const r = Math.min(radius, width / 2, depth / 2);
  const corners = [
    [width / 2 - r, depth / 2 - r, 0],
    [width / 2 - r, -depth / 2 + r, 1],
    [-width / 2 + r, -depth / 2 + r, 2],
    [-width / 2 + r, depth / 2 - r, 3],
  ];
  const outline = [];
  for (const [cx, cz, k] of corners)
    for (let s = 0; s <= perCorner; s++) {
      const angle = Math.PI / 2 - (k + s / perCorner) * (Math.PI / 2);
      outline.push([cx + r * Math.cos(angle), cz + r * Math.sin(angle)]);
    }
  return outline;
}

export function roundedBox(size, radius, steps = 6) {
  const half = size.map((value) => value / 2);
  const r = Math.min(radius, ...half);
  const inner = half.map((value) => value - r);
  const positions = [];
  const normals = [];
  const indices = [];
  const faces = [
    [0, 1, 2, 1],
    [0, 2, 1, -1],
    [1, 2, 0, 1],
    [1, 0, 2, -1],
    [2, 0, 1, 1],
    [2, 1, 0, -1],
  ];
  for (const [axis, u, v, sign] of faces) {
    const start = positions.length / 3;
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps; j++) {
        const p = [0, 0, 0];
        p[axis] = sign * half[axis];
        p[u] = (i / steps - 0.5) * 2 * half[u];
        p[v] = (j / steps - 0.5) * 2 * half[v];
        const core = p.map((value, k) => Math.max(-inner[k], Math.min(inner[k], value)));
        const out = normalize(p.map((value, k) => value - core[k]));
        positions.push(...core.map((value, k) => value + out[k] * r));
        normals.push(...out);
      }
    for (let i = 0; i < steps; i++)
      for (let j = 0; j < steps; j++) {
        const [a, b, c, d] = [
          start + i * (steps + 1) + j,
          start + (i + 1) * (steps + 1) + j,
          start + i * (steps + 1) + j + 1,
          start + (i + 1) * (steps + 1) + j + 1,
        ];
        indices.push(a, b, c, c, b, d);
      }
  }
  return { positions, normals, indices };
}

export function moved(mesh, at, axis = 'y') {
  const turn = {
    y: ([x, y, z]) => [x, y, z],
    x: ([x, y, z]) => [y, -x, z],
    '-x': ([x, y, z]) => [-y, x, z],
    z: ([x, y, z]) => [x, -z, y],
    '-z': ([x, y, z]) => [x, z, -y],
  }[axis];
  const positions = [];
  const normals = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p = turn(mesh.positions.slice(i, i + 3));
    positions.push(p[0] + at[0], p[1] + at[1], p[2] + at[2]);
    normals.push(...turn(mesh.normals.slice(i, i + 3)));
  }
  return { positions, normals, indices: mesh.indices.slice() };
}

export function splitParts(positions, indices, cell) {
  const count = positions.length / 3;
  const cellOf = new Map();
  const vertexCell = new Int32Array(count);
  const cells = [];
  for (let v = 0; v < count; v++) {
    const x = Math.floor(positions[v * 3] / cell);
    const y = Math.floor(positions[v * 3 + 1] / cell);
    const z = Math.floor(positions[v * 3 + 2] / cell);
    const key = `${x},${y},${z}`;
    let id = cellOf.get(key);
    if (id === undefined) {
      id = cells.length;
      cellOf.set(key, id);
      cells.push([x, y, z]);
    }
    vertexCell[v] = id;
  }
  const parent = new Int32Array(cells.length).map((_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < indices.length; t += 3) {
    union(vertexCell[indices[t]], vertexCell[indices[t + 1]]);
    union(vertexCell[indices[t]], vertexCell[indices[t + 2]]);
  }
  cells.forEach(([x, y, z], id) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const other = cellOf.get(`${x + dx},${y + dy},${z + dz}`);
          if (other !== undefined) union(id, other);
        }
  });
  const byRoot = new Map();
  const triangleCount = indices.length / 3;
  const triangleRoot = new Int32Array(triangleCount);
  for (let t = 0; t < triangleCount; t++) {
    const root = find(vertexCell[indices[t * 3]]);
    triangleRoot[t] = root;
    let part = byRoot.get(root);
    if (!part) {
      part = {
        triangles: 0,
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      byRoot.set(root, part);
    }
    part.triangles++;
    for (let corner = 0; corner < 3; corner++) {
      const v = indices[t * 3 + corner];
      for (let axis = 0; axis < 3; axis++) {
        const value = positions[v * 3 + axis];
        if (value < part.min[axis]) part.min[axis] = value;
        if (value > part.max[axis]) part.max[axis] = value;
      }
    }
  }
  const parts = [...byRoot.entries()]
    .map(([root, part]) => ({ root, ...part }))
    .sort((a, b) => b.triangles - a.triangles);
  const indexOfRoot = new Map(parts.map((part, i) => [part.root, i]));
  const triangleParts = new Int32Array(triangleCount);
  for (let t = 0; t < triangleCount; t++) triangleParts[t] = indexOfRoot.get(triangleRoot[t]);
  return {
    parts: parts.map(({ triangles, min, max }) => ({ triangles, min, max })),
    triangleParts,
  };
}

export function partAt(parts, point) {
  const inside = parts
    .map((part, index) => ({ part, index }))
    .filter(({ part }) =>
      point.every((value, axis) => value >= part.min[axis] && value <= part.max[axis]),
    );
  if (inside.length !== 1)
    throw new Error(
      `${inside.length} parts contain the point ${point.join(', ')}; a recipe names exactly one`,
    );
  return inside[0].index;
}

export function takePart(arrays, triangleParts, part) {
  const { positions, normals, uvs, indices } = arrays;
  const remap = new Map();
  const out = { positions: [], normals: [], uvs: [], indices: [] };
  for (let t = 0; t < triangleParts.length; t++) {
    if (triangleParts[t] !== part) continue;
    for (let corner = 0; corner < 3; corner++) {
      const v = indices[t * 3 + corner];
      let to = remap.get(v);
      if (to === undefined) {
        to = remap.size;
        remap.set(v, to);
        out.positions.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
        out.normals.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
        out.uvs.push(uvs[v * 2], uvs[v * 2 + 1]);
      }
      out.indices.push(to);
    }
  }
  return {
    positions: new Float32Array(out.positions),
    normals: new Float32Array(out.normals),
    uvs: new Float32Array(out.uvs),
    indices: new Uint32Array(out.indices),
  };
}

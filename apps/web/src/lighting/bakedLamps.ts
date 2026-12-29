import {
  ClampToEdgeWrapping,
  Color,
  Data3DTexture,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
} from 'three';
import type { Vec3 } from '../geom/types';
import { createScope, type Scope } from '../scope/scope';
import type { Emitter } from './lamps';
import {
  bakeBox,
  boxKey,
  NODE_FLOATS,
  type BakeBox,
  type BakeLamp,
  type BoxBake,
} from './lampBake';

const NODE_CHANNELS = NODE_FLOATS / 4;

export type Baker = (box: BakeBox, lamps: readonly BakeLamp[]) => BoxBake;

interface Owed {
  box: BakeBox;
  lamps: readonly BakeLamp[];
  key: string;
}

const MAP_WIDTH = 2048;

export interface PackedBake {
  volumeSize: Vec3;
  volume: Uint16Array;
  mapSize: [number, number];
  map: Uint16Array;
  slabs: [number, number, number, number][];
  tiles: [number, number, number, number][];
}

export function bakeLamps(emitters: readonly Emitter[]): BakeLamp[] {
  return emitters.map(({ id, position, color, intensity, range, beam, bounds }) => {
    const { r, g, b } = new Color(color);
    return { id, position, color: [r, g, b], intensity, range, beam, bounds };
  });
}

const half = (value: number) => DataUtils.toHalfFloat(value);

function copyNode(
  from: Float32Array,
  start: number,
  to: Uint16Array,
  texel: number,
  channelWidth: number,
): void {
  for (let channel = 0; channel < NODE_CHANNELS; channel++)
    for (let k = 0; k < 4; k++)
      to[(texel + channel * channelWidth) * 4 + k] = half(from[start + channel * 4 + k] ?? 0);
}

function packVolume(
  bakes: readonly BoxBake[],
): Pick<PackedBake, 'volumeSize' | 'volume' | 'slabs'> {
  const wide = Math.max(1, ...bakes.map(({ nodes }) => nodes[0]));
  const deep = Math.max(1, ...bakes.map(({ nodes }) => nodes[2]));
  const high = Math.max(
    1,
    bakes.reduce((sum, { nodes }) => sum + nodes[1], 0),
  );
  const width = wide * NODE_CHANNELS;
  const volume = new Uint16Array(width * high * deep * 4);
  const slabs: PackedBake['slabs'] = [];
  let row = 0;
  for (const { nodes, volume: data } of bakes) {
    const [nx, ny, nz] = nodes;
    slabs.push([row, nx, ny, nz]);
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++)
          copyNode(
            data,
            ((z * ny + y) * nx + x) * NODE_FLOATS,
            volume,
            (z * high + row + y) * width + x,
            wide,
          );
    row += ny;
  }
  return { volumeSize: [width, high, deep], volume, slabs };
}

function packMaps(bakes: readonly BoxBake[]): Pick<PackedBake, 'mapSize' | 'map' | 'tiles'> {
  const width = Math.max(MAP_WIDTH, ...bakes.map(({ tile }) => tile[0] * 2));
  const tiles: PackedBake['tiles'] = [];
  let [x, y, shelf] = [0, 0, 0];
  for (const { tile } of bakes) {
    const [tx, tz] = tile;
    if (x + tx * 2 > width) [x, y, shelf] = [0, y + shelf, 0];
    tiles.push([x, y, tx, tz]);
    x += tx * 2;
    shelf = Math.max(shelf, tz);
  }
  const height = Math.max(1, y + shelf);
  const map = new Uint16Array(width * height * 4);
  bakes.forEach(({ tile: [tx, tz], floor, ceiling }, index) => {
    const [ox = 0, oy = 0] = tiles[index] ?? [];
    for (let z = 0; z < tz; z++)
      for (let t = 0; t < tx; t++)
        for (let k = 0; k < 4; k++) {
          const from = (z * tx + t) * 4 + k;
          map[((oy + z) * width + ox + t) * 4 + k] = half(floor[from] ?? 0);
          map[((oy + z) * width + ox + tx + t) * 4 + k] = half(ceiling[from] ?? 0);
        }
  });
  return { mapSize: [width, height], map, tiles };
}

export const packBakes = (bakes: readonly BoxBake[]): PackedBake => ({
  ...packVolume(bakes),
  ...packMaps(bakes),
});

function filtered<T extends Data3DTexture | DataTexture>(texture: T): T {
  texture.format = RGBAFormat;
  texture.type = HalfFloatType;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export interface ShownBake {
  packed: PackedBake;
  volume: Data3DTexture;
  map: DataTexture;
}

const layoutOf = (boxes: readonly BakeBox[]): string =>
  JSON.stringify(boxes.map(({ id, min, max }) => [id, min, max]));

export const BAKE_SLICE_MS = 8;

export interface BakePace {
  readonly baker?: Baker;
  readonly schedule?: (run: () => void) => void;
  readonly now?: () => number;
}

export class BakedLamps {
  private readonly bakes = new Map<string, BoxBake>();
  private readonly scope: Scope = createScope();
  private readonly baker: Baker;
  private readonly schedule: (run: () => void) => void;
  private readonly now: () => number;
  private slicing = false;
  private owed: Owed[] = [];
  private boxes: readonly BakeBox[] = [];
  private emitters: readonly Emitter[] | undefined;
  private keys: string[] = [];
  private shownKey = '';
  private layout = '';
  private shownLayout = '';
  private current: ShownBake | undefined;

  constructor(
    private readonly baked: () => void,
    pace: BakePace = {},
  ) {
    this.baker = pace.baker ?? bakeBox;
    this.schedule = pace.schedule ?? ((run) => this.scope.after(0, run));
    this.now = pace.now ?? (() => performance.now());
  }

  get shown(): ShownBake | undefined {
    return this.current;
  }

  get baking(): boolean {
    return this.slicing;
  }

  update(boxes: readonly BakeBox[], emitters: readonly Emitter[]): ShownBake | undefined {
    if (boxes !== this.boxes || emitters !== this.emitters) {
      const lamps = bakeLamps(emitters);
      this.boxes = boxes;
      this.layout = layoutOf(boxes);
      this.emitters = emitters;
      this.keys = boxes.map((box) => boxKey(box, lamps));
      this.owed = boxes.flatMap((box, index) => {
        const key = this.keys[index] ?? '';
        return this.bakes.has(key) ? [] : [{ box, lamps, key }];
      });
    }
    if (this.owed.length > 0 && !this.slicing) {
      this.slicing = true;
      this.schedule(() => this.slice());
    }
    return this.show();
  }

  private slice(): void {
    if (this.scope.ended) return;
    const until = this.now() + BAKE_SLICE_MS;
    do {
      const next = this.owed.shift();
      if (next) this.bakes.set(next.key, this.baker(next.box, next.lamps));
    } while (this.owed.length > 0 && this.now() < until);
    if (this.owed.length > 0) return this.schedule(() => this.slice());
    this.slicing = false;
    this.baked();
  }

  private show(): ShownBake | undefined {
    const joined = this.keys.join('\n');
    if (joined === this.shownKey) return this.current;
    const ready = this.keys.flatMap((key) => this.bakes.get(key) ?? []);
    if (ready.length < this.keys.length)
      return this.shownLayout === this.layout ? this.current : undefined;
    for (const key of this.bakes.keys()) if (!this.keys.includes(key)) this.bakes.delete(key);
    const packed = packBakes(ready);
    this.release();
    const volume = filtered(new Data3DTexture(packed.volume, ...packed.volumeSize));
    const map = filtered(new DataTexture(packed.map, ...packed.mapSize));
    this.current = { packed, volume, map };
    this.shownKey = joined;
    this.shownLayout = this.layout;
    return this.current;
  }

  dispose(): void {
    this.scope.end();
    this.release();
  }

  private release(): void {
    this.current?.volume.dispose();
    this.current?.map.dispose();
    this.current = undefined;
  }
}

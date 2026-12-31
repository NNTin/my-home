import {
  typeId,
  type CatalogTypeId,
  type CustomTexture,
  type ParamValues,
  type TypeId,
} from '@my-home/shared';
import type { Vec2, Vec3 } from '../geom/types';
import type { Beam } from '../graphics/roomBounds';

export interface PieceContext {
  width: number;
  height: number;
  wallDepth: number;
  sill?: number;
  outside?: 1 | -1;
  headroom?: number;
  ceilingStep?: { reach: number; headroom: number };
  pier?: { before?: number; after?: number; rodBefore?: true; rodAfter?: true };
}

export type PartRole =
  | 'frame'
  | 'sash'
  | 'glass'
  | 'panel'
  | 'leaf'
  | 'post'
  | 'body'
  | 'detail'
  | 'handle'
  | 'board'
  | 'sill'
  | 'shutter'
  | 'curtain'
  | 'blind';

export interface PartMaterial {
  finish?: string;
  texture?: CustomTexture;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  metalness?: number;
  roughness?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  shadowProxy?: true;
  glow?: number;
  lamp?: true;
  backlit?: true;
}

export interface PartUv {
  origin: Vec3;
  u: Vec3;
  v: Vec3;
}

interface PartBase {
  center: Vec3;
  size: Vec3;
  rotationY: number;
  rotationX?: number;
  color: string;
  material?: PartMaterial;
  role: PartRole;
  loose?: true;
  uv?: PartUv;
}

export type PartShape =
  | { shape: 'box' | 'cylinder' }
  | { shape: 'roundedBox'; radius: number }
  | { shape: 'extrude' | 'lathe'; profile: Vec2[] }
  | { shape: 'sheet'; columns: number; points: Vec3[]; uvs: Vec2[]; backlight?: number[] };

export type Part = PartBase & PartShape;

export interface DimensionLine {
  from: Vec3;
  to: Vec3;
  value: number;
  label: string;
  name?: string;
}

export interface PieceEmitter {
  position: Vec3;
  color: string;
  intensity: number;
  range: number;
  beam?: Beam;
}

export interface PartState {
  selected: boolean;
  colliding: boolean;
}

export type SectionRole = PartRole | 'wall';

export interface SectionShape {
  role: SectionRole;
  color: string;
  z: [number, number];
  y: [number, number];
}

export interface PieceModule {
  id: TypeId;
  parts(values: ParamValues, ctx: PieceContext): Part[];
  dimensions(values: ParamValues, ctx: PieceContext): DimensionLine[];
  section?(values: ParamValues, ctx: PieceContext): SectionShape[];
  emits?(values: ParamValues, ctx: PieceContext): PieceEmitter[];
  shadow?(values: ParamValues, ctx: PieceContext): Part[];
}

export const definePiece = <const Id extends string>(
  module: Omit<PieceModule, 'id'> & {
    id: Id & (Id & TypeId extends CatalogTypeId ? unknown : never);
  },
): PieceModule => ({ ...module, id: typeId(module.id) });

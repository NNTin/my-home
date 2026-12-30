import type { TextureFit } from '../finishes/custom-texture';
import type { CameraCapability } from './camera';
import type { PieceModelId } from './piece-models';
import type { CellsOf } from './cells';
import type { OpeningType } from './opening-type';
import { brandTypeId, type CatalogKind, type TypeId } from './ids';
import type { ListedParamSpec, ParamSpec, ParamValues } from './params';
import type { SpotsOf } from './spots';

export type PlacementKind = 'wall' | 'roof' | 'fence' | 'floor';

export type Mounting = 'floor' | 'wall' | 'ceiling';

export type CatalogFamily =
  | 'window'
  | 'door'
  | 'gate'
  | 'furniture'
  | 'kitchen'
  | 'appliance'
  | 'bath'
  | 'decor'
  | 'electric'
  | 'fixture'
  | 'garden';

export interface Allowance {
  sides?: number;
  above?: number;
  below?: number;
  front?: number;
  back?: number;
  toFloor?: true;
  pastStep?: true;
  swing?: true;
  emitter?: number;
  nominal?: number;
  clearance?: number;
}

export const ALLOWANCE_LENGTHS = [
  'sides',
  'above',
  'below',
  'front',
  'back',
  'emitter',
  'clearance',
] as const;

export interface SharedSpace {
  with: string;
}

export interface PlanPiece {
  center: [number, number];
  rotationY: number;
  width: number;
  depth: number;
  height: number;
}

export interface LoosePiece {
  piece: number;
  x: string;
  z: string;
  turn: string;
}

export interface LightSpec {
  rgb: string;
}

export interface CatalogType {
  id: TypeId;
  kind: CatalogKind;
  family: CatalogFamily;
  name: string;
  category?: string;
  placement: PlacementKind;
  mounting?: Mounting;
  elevation?: number;
  openingTypes?: readonly OpeningType[];
  preview?: { width: number; height: number; sill: number; wallDepth: number };
  params: Readonly<Record<string, ParamSpec>>;
  texture?: string;
  textureFit?: TextureFit;
  model?: PieceModelId;
  camera?: CameraCapability;
  snapping?: { wall: 'back' | 'any' | 'none' };
  footprint?: 'rectangle' | 'ellipse' | 'corner' | 'chamfer' | 'none';
  plan?: (values: ParamValues) => PlanPiece[];
  loose?: LoosePiece;
  allowance?: Allowance;
  sharesSpaceWith?: readonly SharedSpace[];
  light?: LightSpec;
  spots?: SpotsOf;
  cells?: CellsOf;
}

export interface DescribedType extends CatalogType {
  description: string;
}

export interface ListedType extends Omit<CatalogType, 'params' | 'allowance' | 'sharesSpaceWith'> {
  description: string;
  params: Readonly<Record<string, ListedParamSpec>>;
  allowance?: Allowance & { why: string };
  sharesSpaceWith?: readonly (SharedSpace & { why: string })[];
}

export const rgbLightParam = (type: Pick<CatalogType, 'light'>): string | undefined =>
  type.light?.rgb;

export const isPlacedKind = (type: Pick<CatalogType, 'kind'>): boolean =>
  type.kind === 'furniture' || type.kind === 'fixtures' || type.kind === 'outdoor';

export const isOutdoorKind = (type: Pick<CatalogType, 'kind'>): boolean => type.kind === 'outdoor';

export const mountingOf = (type: Pick<CatalogType, 'mounting'>): Mounting =>
  type.mounting ?? 'floor';

export type TypeDefinition<Id extends string> = Omit<CatalogType, 'id'> & { id: Id };

export const defineType = <const Id extends string>(
  type: TypeDefinition<Id>,
): CatalogType & { id: Id & TypeId } => ({ ...type, id: brandTypeId(type.id) });

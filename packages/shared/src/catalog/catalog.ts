import type { z } from 'zod';
import type { definitions } from './definitions/all';
import { TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY } from '../finishes/custom-texture';
import { partFinishProblem } from '../finishes/library';
import { brandTypeId, isTypeId, type TypeId } from './ids';
import { HexColor } from '../finishes/color';
import { PIECE_MODEL_SIZES, PieceModelId } from './piece-models';
import { cameraProblem } from './camera';
import type { ParamSpec } from './params';
import {
  ALLOWANCE_LENGTHS,
  isPlacedKind,
  type Allowance,
  type CatalogType,
  type TypeDefinition,
} from './types';

export interface Catalog {
  types: readonly CatalogType[];
  get(id: string): CatalogType | undefined;
}

type RangedSpec = Extract<ParamSpec, { min: number }>;

function rangedProblem(spec: RangedSpec): string | undefined {
  if (spec.type === 'count' && ![spec.min, spec.max, spec.default].every(Number.isInteger)) {
    return 'a count needs integer limits and default';
  }
  if (spec.min > spec.max) return `min ${spec.min} is above max ${spec.max}`;
  if (spec.default < spec.min || spec.default > spec.max) {
    return `default ${spec.default} is outside ${spec.min} to ${spec.max}`;
  }
  return undefined;
}

function specProblem(spec: ParamSpec): string | undefined {
  switch (spec.type) {
    case 'color':
      return HexColor.safeParse(spec.default).data === spec.default
        ? undefined
        : `default ${spec.default} is not a lower-case #rrggbb colour`;
    case 'number':
      return Number.isFinite(spec.default) ? undefined : 'default must be a finite number';
    case 'length':
    case 'angle':
    case 'factor':
    case 'count':
      return rangedProblem(spec);
    case 'fraction':
      if (!(spec.step > 0 && spec.step <= 1)) return `step ${spec.step} must be in (0, 1]`;
      return spec.default >= 0 && spec.default <= 1 ? undefined : 'default must be from 0 to 1';
    case 'choice': {
      const values = spec.options.map((o) => o.value);
      if (values.length < 2) return 'a choice needs at least two options';
      if (new Set(values).size !== values.length) return 'duplicate option values';
      if (!values.includes(spec.default)) return `default ${spec.default} is not an option`;
      return spec.finish ? values.map((v) => partFinishProblem(v)).find(Boolean) : undefined;
    }
  }
}

function footprintProblem(type: TypeDefinition<string>): string | undefined {
  if (type.footprint !== 'corner' && type.footprint !== 'chamfer') return undefined;
  const spec = type.params.corner;
  const sides = spec?.type === 'choice' ? spec.options.map((o) => o.value).sort() : [];
  return sides.join() === 'left,right'
    ? undefined
    : `a ${type.footprint} footprint needs a "corner" choice of "left" and "right"`;
}

function allowanceProblem(allowance: Allowance, wallOpening: boolean): string | undefined {
  const reaches = ALLOWANCE_LENGTHS.filter((side) => allowance[side] !== undefined);
  if (
    reaches.length === 0 &&
    !allowance.toFloor &&
    !allowance.swing &&
    allowance.nominal === undefined
  )
    return 'an allowance allows something: a side, the floor, a swing, an emitter, a clearance or a nominal size';
  const bad = reaches.find((side) => !(Number.isFinite(allowance[side]) && allowance[side]! > 0));
  if (bad) return `allowance "${bad}" must be a positive length in metres`;
  if (allowance.nominal !== undefined && !(allowance.nominal > 0 && allowance.nominal < 1))
    return 'allowance "nominal" is a fraction of the measure, above 0 and below 1';
  if (allowance.toFloor && !wallOpening) return 'only a piece in a wall opening reaches the floor';
  if (allowance.pastStep && !wallOpening)
    return 'only a piece in a wall opening hangs in front of a ceiling step';
  if (allowance.swing && !wallOpening) return 'only a piece in a wall opening swings out of it';
  return undefined;
}

const SIZE_KEYS = ['width', 'height', 'depth'] as const;

function modelProblem(type: TypeDefinition<string>): string | undefined {
  if (type.model === undefined) return undefined;
  const known = PieceModelId.safeParse(type.model);
  if (!known.success) return `"model" ${String(type.model)} is not a model of the assets`;
  if (!isPlacedKind(type)) return 'only a placed piece names a model';
  const size = PIECE_MODEL_SIZES[known.data];
  const free = SIZE_KEYS.find((key) => {
    const spec = type.params[key];
    return spec?.type !== 'length' || spec.min !== size[key] || spec.max !== size[key];
  });
  return free && `"${free}" is the model's ${size[free]} m, fixed`;
}

const extentProblem = (type: TypeDefinition<string>): string | undefined =>
  modelProblem(type) ??
  cameraProblem(type) ??
  footprintProblem(type) ??
  (type.allowance && allowanceProblem(type.allowance, type.placement === 'wall'));

function textureProblem(type: TypeDefinition<string>): string | undefined {
  if (type.texture === undefined) {
    return type.textureFit === undefined
      ? undefined
      : '"textureFit" says how the custom texture of "texture" is drawn';
  }
  if (type.texture.trim() === '') return '"texture" says which surface a custom texture covers';
  const taken = [TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY].find((key) => key in type.params);
  return taken && `parameter "${taken}" is the name of the custom texture's override`;
}

export function createCatalog(types: readonly TypeDefinition<string>[]): Catalog {
  const byId = new Map<string, CatalogType>();
  for (const type of types) {
    const fail = (message: string): never => {
      throw new Error(`Invalid catalogue type "${type.id}": ${message}`);
    };
    if (!isTypeId(type.id)) fail('the id must look like "family.name"');
    if (byId.has(type.id)) fail('duplicate id');
    const placed = isPlacedKind(type);
    if (placed !== (type.placement === 'floor'))
      fail('furniture, fixtures and outdoor pieces, and only they, are placed');
    if (!placed && (type.mounting !== undefined || type.elevation !== undefined)) {
      fail('only placed pieces have a mounting or an elevation');
    }
    if ((type.kind === 'outdoor') !== (type.family === 'garden')) {
      fail('outdoor pieces, and only they, are in the garden family');
    }
    if (type.kind === 'outdoor' && (type.mounting ?? 'floor') !== 'floor') {
      fail('an outdoor piece stands on the ground');
    }
    if (type.elevation !== undefined) {
      if (!(type.elevation >= 0)) fail(`elevation ${type.elevation} must not be negative`);
      if (type.mounting === 'ceiling') fail('a ceiling piece has no elevation');
    }
    for (const [key, spec] of Object.entries(type.params)) {
      const problem = specProblem(spec);
      if (problem) fail(`parameter "${key}": ${problem}`);
    }
    const texture = textureProblem(type);
    if (texture) fail(texture);
    const unfit = extentProblem(type);
    if (unfit) fail(unfit);
    if (type.light) {
      const spec = type.params[type.light.rgb];
      if (spec?.type !== 'color' || spec.tier !== 'basic')
        fail(`light.rgb "${type.light.rgb}" must name a basic colour parameter`);
      if (!isPlacedKind(type)) fail('only placed pieces are lights');
    }
    byId.set(type.id, { ...type, id: brandTypeId(type.id) });
  }
  for (const type of byId.values()) {
    for (const shared of type.sharesSpaceWith ?? []) {
      const fail = (message: string): never => {
        throw new Error(`Invalid catalogue type "${type.id}": sharesSpaceWith: ${message}`);
      };
      const other = byId.get(shared.with);
      if (!other) fail(`"${shared.with}" is not in the catalogue`);
      else if (!isPlacedKind(type) || !isPlacedKind(other)) fail('only placed pieces share space');
    }
  }
  return { types: [...byId.values()], get: (id) => byId.get(id) };
}

export type CatalogTypeId = (typeof definitions)[number]['id'];
type Unbranded<Id> = Id extends infer Name & z.$brand<'TypeId'> ? Name : never;
export type CatalogTypeName = Unbranded<CatalogTypeId>;

export const typeId = <const Id extends string>(
  id: Id & (Id & TypeId extends CatalogTypeId ? unknown : never),
): Id & TypeId => brandTypeId(id);

let provided: Catalog | undefined;

export function provideCatalog(types: Catalog) {
  provided = types;
}

function loaded(): Catalog {
  if (!provided)
    throw new Error(
      'The catalogue is not loaded: import @my-home/shared/all-types, or in the web app await loadPieces() (catalog/load.ts) first',
    );
  return provided;
}

export const catalog: Catalog = {
  get types() {
    return loaded().types;
  },
  get: (id) => loaded().get(id),
};

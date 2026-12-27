import type { z } from 'zod';
import { appliances } from './definitions/appliances';
import { bath } from './definitions/bath';
import { doors } from './definitions/doors';
import { fixtures } from './definitions/fixtures';
import { furniture } from './definitions/furniture';
import { garden } from './definitions/garden';
import { gates } from './definitions/gates';
import { kitchen } from './definitions/kitchen';
import { pets } from './definitions/pets';
import { windows } from './definitions/windows';
import { devices } from './definitions/devices';
import { workRoom } from './definitions/work-room';
import { walls } from './definitions/walls';
import { TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY } from '../finishes/custom-texture';
import { partFinishProblem } from '../finishes/library';
import { brandTypeId, isTypeId, type TypeId } from './ids';
import { HexColor } from '../finishes/color';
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
    case 'count': {
      if (spec.type === 'count' && ![spec.min, spec.max, spec.default].every(Number.isInteger)) {
        return 'a count needs integer limits and default';
      }
      if (spec.min > spec.max) return `min ${spec.min} is above max ${spec.max}`;
      if (spec.default < spec.min || spec.default > spec.max) {
        return `default ${spec.default} is outside ${spec.min} to ${spec.max}`;
      }
      return undefined;
    }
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
  if (allowance.why.trim() === '') return 'an allowance says why';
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

const extentProblem = (type: TypeDefinition<string>): string | undefined =>
  footprintProblem(type) ??
  (type.allowance && allowanceProblem(type.allowance, type.placement === 'wall'));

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
    if (type.texture !== undefined) {
      if (type.texture.trim() === '') fail('"texture" says which surface a custom texture covers');
      const taken = [TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY].find((key) => key in type.params);
      if (taken) fail(`parameter "${taken}" is the name of the custom texture's override`);
    }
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
      if (shared.why.trim() === '') fail(`says why it may overlap "${shared.with}"`);
    }
  }
  return { types: [...byId.values()], get: (id) => byId.get(id) };
}

const definitions = [
  ...windows,
  ...doors,
  ...gates,
  ...furniture,
  ...workRoom,
  ...devices,
  ...pets,
  ...kitchen,
  ...appliances,
  ...bath,
  ...walls,
  ...fixtures,
  ...garden,
];

export type CatalogTypeId = (typeof definitions)[number]['id'];
type Unbranded<Id> = Id extends infer Name & z.$brand<'TypeId'> ? Name : never;
export type CatalogTypeName = Unbranded<CatalogTypeId>;

export const typeId = <const Id extends string>(
  id: Id & (Id & TypeId extends CatalogTypeId ? unknown : never),
): Id & TypeId => brandTypeId(id);

export const catalog = createCatalog(definitions);

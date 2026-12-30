import { z } from 'zod';
import { HexColor } from '../finishes/color';
import {
  customTextureOf,
  GeneratedImageId,
  TEXTURE_IMAGE_ID_KEY,
  TEXTURE_METRES_KEY,
  TEXTURE_PAIR_MESSAGE,
  TEXTURE_WHOLE_MESSAGE,
  TextureMetres,
} from '../finishes/custom-texture';
import type { ParamSpec, ParamValues } from './params';
import type { CatalogType } from './types';

function buildSchema(spec: ParamSpec): z.ZodType<string | number> {
  switch (spec.type) {
    case 'color':
      return HexColor;
    case 'length':
    case 'angle':
    case 'factor':
      return z.number().min(spec.min).max(spec.max);
    case 'count':
      return z.number().int().min(spec.min).max(spec.max);
    case 'number':
      return z.number();
    case 'fraction':
      return z.number().min(0).max(1);
    case 'choice':
      return z.enum(spec.options.map((o) => o.value) as [string, ...string[]]);
  }
}

const schemas = new WeakMap<ParamSpec, z.ZodType<string | number>>();

export function valueSchema(spec: ParamSpec): z.ZodType<string | number> {
  let schema = schemas.get(spec);
  if (!schema) {
    schema = buildSchema(spec);
    schemas.set(spec, schema);
  }
  return schema;
}

const basicEntries = (type: CatalogType) =>
  Object.entries(type.params).filter(([, spec]) => spec.tier === 'basic');

export function defaultParams(type: CatalogType): ParamValues {
  return Object.fromEntries(Object.entries(type.params).map(([key, spec]) => [key, spec.default]));
}

const TEXTURE_KEYS = [TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY] as const;

const withoutGaps = (values: Record<string, string | number | undefined>): ParamValues =>
  Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  );

export function basicOverridesSchema(type: CatalogType): z.ZodType<ParamValues> {
  const shape = Object.fromEntries(
    basicEntries(type).map(([key, spec]) => [key, valueSchema(spec).optional()]),
  );
  if (type.texture === undefined) return z.strictObject(shape).transform(withoutGaps);
  if (type.textureFit === 'whole') {
    return z
      .strictObject({
        ...shape,
        [TEXTURE_IMAGE_ID_KEY]: GeneratedImageId.optional(),
        [TEXTURE_METRES_KEY]: z.undefined({ error: TEXTURE_WHOLE_MESSAGE }).optional(),
      })
      .transform(withoutGaps);
  }
  return z
    .strictObject({
      ...shape,
      [TEXTURE_IMAGE_ID_KEY]: GeneratedImageId.optional(),
      [TEXTURE_METRES_KEY]: TextureMetres.optional(),
    })
    .superRefine((values: Record<string, unknown>, ctx) => {
      const missing = TEXTURE_KEYS.filter((key) => values[key] === undefined);
      if (missing.length === 1) {
        ctx.addIssue({ code: 'custom', path: [missing[0]!], message: TEXTURE_PAIR_MESSAGE });
      }
    })
    .transform(withoutGaps);
}

export function effectiveParams(
  type: CatalogType,
  overrides?: unknown,
): { values: ParamValues; ignored: string[] } {
  const values = defaultParams(type);
  const ignored: string[] = [];
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return { values, ignored };
  }
  const texture =
    type.texture === undefined ? undefined : customTextureOf(overrides, type.textureFit);
  if (texture) {
    values[TEXTURE_IMAGE_ID_KEY] = texture.imageId;
    if (texture.metres !== undefined) values[TEXTURE_METRES_KEY] = texture.metres;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (texture && key === TEXTURE_IMAGE_ID_KEY) continue;
    if (texture?.metres !== undefined && key === TEXTURE_METRES_KEY) continue;
    const spec = Object.hasOwn(type.params, key) ? type.params[key] : undefined;
    const parsed = spec?.tier === 'basic' ? valueSchema(spec).safeParse(value) : undefined;
    if (parsed?.success) values[key] = parsed.data;
    else ignored.push(key);
  }
  return { values, ignored };
}

import { basicOverridesSchema, catalog, type ParamValues } from '@my-home/shared';

export type ParamOutcome = { ok: true; params: ParamValues } | { ok: false; reason: string };

export function withParam(
  typeId: string,
  params: ParamValues,
  key: string,
  value: string | number | undefined,
): ParamOutcome {
  const type = catalog.get(typeId);
  if (!type) return { ok: false, reason: `Type "${typeId}" is not in the catalogue` };
  const rest = Object.fromEntries(Object.entries(params).filter(([k]) => k !== key));
  if (value === undefined || type.params[key]?.default === value) return { ok: true, params: rest };
  const parsed = basicOverridesSchema(type).safeParse({ [key]: value });
  if (!parsed.success) {
    const known = type.params[key]?.tier === 'basic';
    return {
      ok: false,
      reason: known ? `Not a valid value for ${key}` : `${key} cannot be changed on this type`,
    };
  }
  return { ok: true, params: { ...rest, ...parsed.data } };
}

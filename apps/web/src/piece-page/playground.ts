import { basicOverridesSchema, type CatalogType, type ParamValues } from '@my-home/shared';

const toBase64Url = (text: string) =>
  btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromBase64Url = (text: string) => atob(text.replace(/-/g, '+').replace(/_/g, '/'));

export function encodeOverrides(overrides: ParamValues): string {
  return Object.keys(overrides).length === 0 ? '' : toBase64Url(JSON.stringify(overrides));
}

export function decodeOverrides(type: CatalogType, text: string | null): ParamValues {
  if (!text) return {};
  try {
    const parsed = basicOverridesSchema(type).safeParse(JSON.parse(fromBase64Url(text)));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function withOverride(
  type: CatalogType,
  overrides: ParamValues,
  key: string,
  value: string | number,
): ParamValues {
  const rest = Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== key));
  return type.params[key]?.default === value ? rest : { ...rest, [key]: value };
}

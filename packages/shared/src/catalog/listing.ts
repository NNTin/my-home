import { finishes } from '../finishes/library';
import type { TypeAbout } from './about';
import { catalog, type Catalog } from './catalog';
import { catalogDescriptions } from './descriptions';
import { agentHqAbout } from './definitions/agent-hq.about';
import { appliancesAbout } from './definitions/appliances.about';
import { bathAbout } from './definitions/bath.about';
import { bedRoomAbout } from './definitions/bed-room.about';
import { devicesAbout } from './definitions/devices.about';
import { displayCabinetAbout } from './definitions/display-cabinet.about';
import { doorsAbout } from './definitions/doors.about';
import { fixturesAbout } from './definitions/fixtures.about';
import { furnitureAbout } from './definitions/furniture.about';
import { gardenAbout } from './definitions/garden.about';
import { gatesAbout } from './definitions/gates.about';
import { housePlantsAbout } from './definitions/house-plants.about';
import { infrastructureAbout } from './definitions/infrastructure.about';
import { kitchenAbout } from './definitions/kitchen.about';
import { petsAbout } from './definitions/pets.about';
import { wallsAbout } from './definitions/walls.about';
import { windowsAbout } from './definitions/windows.about';
import { workRoomAbout } from './definitions/work-room.about';
import type { ListedParamSpec, ParamSpec } from './params';
import type { CatalogType, ListedType } from './types';

export type { TypeAbout } from './about';

export interface CatalogListing {
  types: readonly ListedType[];
  get(id: string): ListedType | undefined;
}

const said = (text: string | undefined): text is string => text !== undefined && text.trim() !== '';

const sameKeys = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const labelOf = (key: string) =>
  sentence(key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`).replace(/\bcolor\b/g, 'colour'));

const optionLabelOf = (value: string) => sentence(value.replace(/-/g, ' '));

function textOf(
  given: string | undefined,
  fallback: string,
  what: string,
  fail: (message: string) => never,
): string {
  if (given === undefined) return fallback;
  if (!said(given)) fail(`${what} needs a label`);
  if (given === fallback) fail(`${what} is labelled "${given}", as it is without a label`);
  return given;
}

function listedSpec(
  key: string,
  spec: ParamSpec,
  about: TypeAbout,
  fail: (message: string) => never,
): ListedParamSpec {
  const label = textOf(about.labels?.[key], labelOf(key), `parameter "${key}"`, fail);
  if (spec.type !== 'choice') {
    if (about.options?.[key]) fail(`parameter "${key}" is no choice and has no option labels`);
    return { ...spec, label };
  }
  if (spec.finish) {
    if (about.options?.[key]) fail(`parameter "${key}" takes its option labels from the finishes`);
    const options = spec.options.map(({ value }) => ({
      value,
      label: finishes.get(value)?.name ?? value,
    }));
    return { ...spec, label, options };
  }
  const named = about.options?.[key] ?? {};
  const values = spec.options.map((o) => o.value);
  const stray = Object.keys(named).find((value) => !values.includes(value));
  if (stray) fail(`parameter "${key}" has a label for "${stray}", which is none of its options`);
  const options = spec.options.map(({ value }) => ({
    value,
    label: textOf(named[value], optionLabelOf(value), `option "${value}" of "${key}"`, fail),
  }));
  return { ...spec, label, options };
}

export function listedTypeOf(
  type: CatalogType,
  about: TypeAbout = {},
  description: string | undefined = undefined,
): ListedType {
  const fail = (message: string): never => {
    throw new Error(`Invalid catalogue type "${type.id}": ${message}`);
  };
  if (description === undefined) return fail('a type needs its texts, a description first');
  if (!said(description)) fail('a type needs a description');
  const keys = Object.keys(type.params);
  const extra = Object.keys(about.labels ?? {}).find((key) => !keys.includes(key));
  if (extra) fail(`label for "${extra}", which is no parameter`);
  const params = Object.fromEntries(
    keys.map((key) => [key, listedSpec(key, type.params[key] as ParamSpec, about, fail)]),
  );
  const { allowance, sharesSpaceWith, ...rest } = type;
  if (Boolean(allowance) !== (about.allowance !== undefined))
    fail(allowance ? 'an allowance says why' : 'a why for an allowance it does not have');
  if (about.allowance !== undefined && !said(about.allowance)) fail('an allowance says why');
  const shared = (sharesSpaceWith ?? []).map((space) => {
    const why = about.shares?.[space.with];
    if (!said(why)) return fail(`sharesSpaceWith: says why it may overlap "${space.with}"`);
    return { ...space, why };
  });
  if (
    !sameKeys(
      Object.keys(about.shares ?? {}),
      shared.map((s) => s.with),
    )
  )
    fail('a why for each space it shares, and only for them');
  return {
    ...rest,
    description,
    params,
    ...(allowance &&
      about.allowance !== undefined && {
        allowance: { ...allowance, why: about.allowance },
      }),
    ...(sharesSpaceWith && { sharesSpaceWith: shared }),
  };
}

export function joinAbout(
  groups: readonly Readonly<Record<string, TypeAbout>>[],
): Record<string, TypeAbout> {
  const joined: Record<string, TypeAbout> = {};
  for (const group of groups)
    for (const [id, about] of Object.entries(group)) {
      if (id in joined) throw new Error(`Invalid catalogue type "${id}": described twice`);
      joined[id] = about;
    }
  return joined;
}

export function createCatalogListing(
  from: Catalog,
  about: Readonly<Record<string, TypeAbout>>,
  descriptions: Readonly<Record<string, string>>,
): CatalogListing {
  for (const id of [...Object.keys(about), ...Object.keys(descriptions)])
    if (!from.get(id))
      throw new Error(`Invalid catalogue type "${id}": described, but not in the catalogue`);
  const types = from.types.map((type) => listedTypeOf(type, about[type.id], descriptions[type.id]));
  const byId = new Map(types.map((type) => [type.id as string, type]));
  return { types, get: (id) => byId.get(id) };
}

export const catalogAbout = joinAbout([
  agentHqAbout,
  windowsAbout,
  doorsAbout,
  gatesAbout,
  furnitureAbout,
  bedRoomAbout,
  displayCabinetAbout,
  workRoomAbout,
  devicesAbout,
  kitchenAbout,
  appliancesAbout,
  bathAbout,
  fixturesAbout,
  gardenAbout,
  housePlantsAbout,
  infrastructureAbout,
  wallsAbout,
  petsAbout,
]);

let built: CatalogListing | undefined;
const current = () => (built ??= createCatalogListing(catalog, catalogAbout, catalogDescriptions));

export const catalogListing: CatalogListing = {
  get types() {
    return current().types;
  },
  get: (id) => current().get(id),
};

export const listed = (type: Pick<CatalogType, 'id'>): ListedType | undefined =>
  catalogListing.get(type.id);

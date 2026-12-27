import { describe, expect, it } from 'vitest';
import { furnitureSize } from '../model/fit';
import { catalog } from './catalog';
import { defaultParams } from './effective';
import type { ParamValues } from './params';
import { STATUS_ELEMENT_ID, STATUS_KINDS, statusId } from './status';
import { statusOf } from './status-of';
import type { CatalogType } from './types';

const withStatus = catalog.types.filter((t) => statusOf[t.id]);
const elementsOf = (type: CatalogType, values: ParamValues) => statusOf[type.id]?.(values) ?? [];
const extreme = (type: CatalogType, end: 'min' | 'max'): ParamValues =>
  Object.fromEntries(
    Object.entries(type.params).map(([key, spec]) => [
      key,
      'min' in spec && typeof spec[end] === 'number' ? spec[end] : spec.default,
    ]),
  );
const ids = (type: CatalogType, values = defaultParams(type)) =>
  elementsOf(type, values).map((e) => e.id);

describe('status elements of a catalogue type', () => {
  it('are declared by the infrastructure types and the screen', () => {
    expect(withStatus.map((t) => t.id)).toEqual([
      'furniture.screen',
      'furniture.server-rack',
      'furniture.network-cabinet',
      'furniture.router-shelf',
      'furniture.screen-wall',
      'furniture.storage-array',
      'furniture.backup-shelf',
      'furniture.automation-board',
      'furniture.ups',
    ]);
  });

  it('are looked up by the id of a catalogue type', () => {
    for (const id of Object.keys(statusOf)) expect(catalog.get(id), id).toBeDefined();
  });

  it.each(withStatus.map((t) => [t.id, t] as const))(
    '%s names each element once, inside its size, at its defaults and both ends',
    (_id, type) => {
      for (const values of [defaultParams(type), extreme(type, 'min'), extreme(type, 'max')]) {
        const elements = elementsOf(type, values);
        expect(elements.length, type.id).toBeGreaterThan(0);
        expect(new Set(elements.map((e) => e.id)).size).toBe(elements.length);
        const { width, depth, height } = furnitureSize(values);
        for (const { id, kind, at } of elements) {
          expect(id).toMatch(STATUS_ELEMENT_ID);
          expect(STATUS_KINDS).toContain(kind);
          expect(Math.abs(at[0]), id).toBeLessThanOrEqual(width / 2);
          expect(Math.abs(at[2]), id).toBeLessThanOrEqual(depth / 2 + 0.01);
          expect(at[1], id).toBeGreaterThan(0);
          expect(at[1], id).toBeLessThan(height);
        }
      }
    },
  );

  it('numbers rack units from the bottom, devices from the top and screens by row and column', () => {
    const type = (id: string) => {
      const found = catalog.get(id);
      if (!found) throw new Error(`no type ${id}`);
      return found;
    };
    expect(ids(type('furniture.server-rack')).slice(0, 3)).toEqual(['unit-2', 'unit-4', 'unit-6']);
    expect(
      ids(type('furniture.server-rack'), {
        ...defaultParams(type('furniture.server-rack')),
        servers: 40,
      }),
    ).toHaveLength(20);
    expect(ids(type('furniture.network-cabinet'))).toEqual(['switch-1', 'switch-2', 'router-1']);
    expect(ids(type('furniture.screen-wall'))).toEqual([
      'screen-1-1',
      'screen-1-2',
      'screen-1-3',
      'screen-2-1',
      'screen-2-2',
      'screen-2-3',
    ]);
    expect(ids(type('furniture.backup-shelf'))[0]).toBe('box-1-1');
    expect(ids(type('furniture.automation-board'))).toHaveLength(8);
    expect(ids(type('furniture.screen'))).toEqual(['screen']);
  });

  it('makes a status id of the placement and the element', () => {
    expect(statusId('first-floor-server-rack-1', 'unit-2')).toBe(
      'first-floor-server-rack-1/unit-2',
    );
  });
});

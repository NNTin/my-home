// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ABSENT, STUB, ZOD_JSON_SCHEMA, zodWithoutJsonSchema } from './zod-plugin';

const zod = path.dirname(createRequire(import.meta.url).resolve('zod/package.json'));
const folders = ['core', 'classic', 'mini'].map((name) => path.join(zod, 'v4', name));
const modules = folders.flatMap((folder) =>
  readdirSync(folder)
    .filter((name) => name.endsWith('.js'))
    .map((name) => path.join(folder, name)),
);
const replaced = modules.filter((file) => ZOD_JSON_SCHEMA.test(file));
const exported = [...STUB.matchAll(/^export (?:const|class) (\w+)/gm)].map(([, name]) => name);

const FROM = /(?:import|export)\s*\{([^}]*)\}\s*from\s*["']\.{1,2}\/(?:core\/)?([\w-]+)\.js["']/g;

const taken = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(FROM)]
    .filter(([, , module = '']) => replaced.some((name) => path.basename(name, '.js') === module))
    .flatMap(([, names = '']) =>
      names
        .split(',')
        .map((name) => name.trim().split(/\s+as\s+/)[0] ?? '')
        .filter(Boolean),
    );

describe('zod without its JSON Schema conversion (zod-plugin.ts)', () => {
  it('replaces the three modules of zod that hold it, and no other', () => {
    expect(replaced.map((file) => path.basename(file)).sort()).toEqual([
      'json-schema-generator.js',
      'json-schema-processors.js',
      'to-json-schema.js',
    ]);
    const plugin = zodWithoutJsonSchema();
    const load = plugin.load as (id: string) => { code: string } | undefined;
    expect(load(`${replaced[0]}?v=1`)?.code).toBe(STUB);
    expect(load(path.join(zod, 'v4/core/schemas.js'))).toBeUndefined();
    expect(load('/app/src/to-json-schema.js')).toBeUndefined();
  });

  it('exports every name the rest of zod takes from them', () => {
    const names = new Set(
      modules.filter((file) => !replaced.includes(file)).flatMap((file) => taken(file)),
    );
    expect(names.size).toBeGreaterThan(2);
    expect([...names].filter((name) => !exported.includes(name))).toEqual([]);
  });

  it('says what is missing when the conversion is asked for', async () => {
    const stub = (await import(
      /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(STUB)}`
    )) as { toJSONSchema(): unknown; createToJSONSchemaMethod(): () => unknown };
    expect(() => stub.toJSONSchema()).toThrow(ABSENT);
    expect(() => stub.createToJSONSchemaMethod()()).toThrow(ABSENT);
  });

  it('fails a build in which it replaced nothing, unless told that zod may be absent', () => {
    const end = (plugin: ReturnType<typeof zodWithoutJsonSchema>) =>
      (plugin.generateBundle as () => void).call(undefined);
    expect(() => end(zodWithoutJsonSchema())).toThrow(/no longer keeps its JSON Schema/);
    expect(() => end(zodWithoutJsonSchema({ required: false }))).not.toThrow();
  });
});

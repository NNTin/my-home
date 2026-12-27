import type { Plugin } from 'vite';

export const ZOD_JSON_SCHEMA =
  /[\\/]zod[\\/]v4[\\/]core[\\/](?:json-schema-processors|to-json-schema|json-schema-generator)\.js$/;

export const ABSENT = "zod's JSON Schema conversion is not part of the web build (zod-plugin.ts)";

export const STUB = `const absent = () => {
  throw new Error(${JSON.stringify(ABSENT)});
};
export const createToJSONSchemaMethod = () => absent;
export const createStandardJSONSchemaMethod = () => absent;
export const toJSONSchema = absent;
export const initializeContext = absent;
export const handleUnrepresentable = absent;
export const processSchema = absent;
export const process = absent;
export const extractDefs = absent;
export const finalize = absent;
export const allProcessors = {};
export class JSONSchemaGenerator {
  constructor() {
    absent();
  }
}
`;

const fileOf = (id: string) => id.replace(/\?.*$/, '');

export function zodWithoutJsonSchema({ required = true } = {}): Plugin {
  let replaced = 0;
  return {
    name: 'my-home:zod-without-json-schema',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (!ZOD_JSON_SCHEMA.test(fileOf(id))) return undefined;
      replaced++;
      return { code: STUB, map: null };
    },
    generateBundle() {
      if (required && replaced === 0)
        throw new Error(
          'zod no longer keeps its JSON Schema conversion in the modules zod-plugin.ts names: ' +
            'find where it is now, or every page carries it again',
        );
    },
  };
}

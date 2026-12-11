import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { OPENAPI_FILE, openapiDocument } from '../scripts/openapi';

it('commits the OpenAPI document the routes describe (pnpm openapi:generate)', async () => {
  const committed: unknown = JSON.parse(readFileSync(OPENAPI_FILE, 'utf8'));
  expect(committed).toEqual(await openapiDocument());
});

it('resolves every reference of the document to one of its components', async () => {
  const document = (await openapiDocument()) as { components?: { schemas?: object } };
  const named = new Set(Object.keys(document.components?.schemas ?? {}));
  const referenced = [
    ...JSON.stringify(document).matchAll(/"#\/components\/schemas\/([^"]+)"/g),
  ].map(([, name]) => name);
  expect(referenced.length).toBeGreaterThan(0);
  expect([...new Set(referenced)].filter((name) => !named.has(name ?? ''))).toEqual([]);
});

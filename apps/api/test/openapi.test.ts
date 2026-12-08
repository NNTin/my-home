import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { OPENAPI_FILE, openapiDocument } from '../scripts/openapi';

it('commits the OpenAPI document the routes describe (pnpm openapi:generate)', async () => {
  const committed: unknown = JSON.parse(readFileSync(OPENAPI_FILE, 'utf8'));
  expect(committed).toEqual(await openapiDocument());
});

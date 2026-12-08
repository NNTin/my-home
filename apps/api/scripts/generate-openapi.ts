import { writeFile } from 'node:fs/promises';
import { format, resolveConfig } from 'prettier';
import { OPENAPI_FILE, openapiDocument } from './openapi';

const json = JSON.stringify(await openapiDocument(), null, 2);
const options = (await resolveConfig(OPENAPI_FILE)) ?? {};
await writeFile(OPENAPI_FILE, await format(json, { ...options, parser: 'json' }));
console.log(`wrote ${OPENAPI_FILE.pathname}`);

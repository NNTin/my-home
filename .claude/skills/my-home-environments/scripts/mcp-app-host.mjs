import { writeFileSync } from 'node:fs';
import { hostPage, mcpClient, readApp } from './mcp-app.mjs';
import { siteBase } from './site-base.mjs';

const { MCP_KEY: key = '' } = process.env;
const [out, room] = process.argv.slice(2);
const client = mcpClient(siteBase(), key);
const app = await readApp(client, room === '' ? undefined : room);
const scene = await client.callTool({ name: 'get_viewer_scene', arguments: {} });
if (scene.isError) throw new Error(`get_viewer_scene: ${scene.content?.[0]?.text ?? 'failed'}`);
writeFileSync(
  out,
  hostPage({ html: app.resource.text, input: app.input, result: app.result, scene }),
  { mode: 0o600 },
);
console.log(out);

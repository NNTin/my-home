import { checkAgents } from './live-agents-check.mjs';
import { checkFeed } from './live-feed-check.mjs';
import { checkViewers } from './live-viewers.mjs';
import { siteBase } from './site-base.mjs';

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${detail}`}`);
  if (!ok) failures.push(name);
};

const LIMIT_MS = 16 * 60_000;
setTimeout(() => {
  console.log(
    `FAILED: the live check ran over ${LIMIT_MS / 60_000} min; it stopped at the step after the last line above`,
  );
  process.exit(1);
}, LIMIT_MS).unref();

const { home, api } = await checkFeed(check, base);
const model = await api('GET', `/api/homes/${home.id}`);
const host = new URL(base).host;
await checkViewers(check, { base, host, token, homeId: home.id, model });
await checkAgents(check, { base, host, token, homeId: home.id, api });
if (failures.length) {
  console.log(`FAILED: ${failures.length} check(s): ${failures.join('; ')}`);
  process.exit(1);
}

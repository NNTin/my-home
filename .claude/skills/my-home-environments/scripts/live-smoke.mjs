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

const { home, api } = await checkFeed(check, base);
const model = await api('GET', `/api/homes/${home.id}`);
await checkViewers(check, { base, host: new URL(base).host, token, homeId: home.id, model });
if (failures.length) {
  console.log(`FAILED: ${failures.length} check(s): ${failures.join('; ')}`);
  process.exit(1);
}

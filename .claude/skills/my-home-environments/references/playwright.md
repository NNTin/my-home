# Playwright

Attach the token only to requests for the environment's own host. Never use `extraHTTPHeaders`: it sends the
token to every third-party host the page loads from. Chromium here needs `--no-sandbox` and SwiftShader for WebGL.

**Every browser script of every skill launches Chromium with `launch()` of `scripts/browser.mjs`** (a test fails a
script that requires Playwright or launches Chromium itself). It watches every page of every context and, when
the browser closes, prints `ok` or `FAIL` for "no console, page or request errors in the browser" with each error's
message, source and page, and a check that passed exits 1 when there was one (`docs/deployment.md` § Checks on
staging). A smoke that answers a request with a failure on purpose calls `browser.answeredWithFailure(url)`.

Run it as `with-site-token.sh staging -- node e2e.mjs`:

```js
import { chromium } from 'playwright';

const { SITE_BASE, SITE_HOST, SITE_TOKEN } = process.env;
const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ baseURL: SITE_BASE });
await context.route('**/*', (route) => {
  const request = route.request();
  if (new URL(request.url()).host !== SITE_HOST) return route.continue();
  return route.continue({
    headers: { ...request.headers(), authorization: `Bearer ${SITE_TOKEN}` },
  });
});
const page = await context.newPage();
await page.goto('/');
```

## A local look

A local look at one view (a shell change you must see before a push): start the api on PGlite and Vite directly
through their node entries, outside the heavy queue, and run one `screenshot.mjs` at a time with
`SITE_BASE=http://localhost:<port>` (the scripts refuse `127.0.0.1`: Vite listens on `localhost` only).
`?view=eye&room=<id>&look=<deg>` stands back in the room.

- The api: `cd apps/api && NODE_ENV=development PORT=<p> node node_modules/tsx/dist/cli.mjs src/server.ts 9>&-`;
  Vite: `cd apps/web && API_URL=http://localhost:<p> node node_modules/vite/bin/vite.js --port <q> --strictPort 9>&-`.
  Stop both when done, each by its own process, never by a name pattern: other sessions run the same commands.
- The local api starts with the house and **no placements**. Apply the checkout's seed as a deploy would:
  `curl -X PUT -H 'content-type: application/json' --data-binary @data/homes/home.seed.json
http://localhost:<q>/api/homes/home/seed`. It has no photos, so `overlay-shots.sh` cannot run against it.
- `screenshot.mjs` takes its arguments by position: `SITE_BASE=http://localhost:<q> SITE_HOST=localhost:<q>
SITE_TOKEN=local ao-heavy node scripts/screenshot.mjs <out.png> '<path>' <width> <height> '[]' '' canvas`
  (the actions as JSON, then `touch` or `''`, then `canvas` or `''`). `/?focus=<use id>&hints=off` frames one piece.

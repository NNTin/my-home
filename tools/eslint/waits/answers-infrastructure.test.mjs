import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('answers-infrastructure');

const OVERLAY_WITHOUT_THE_FILTER = `
const browser = await chromium.launch({ args: LAUNCH_ARGS });
for (const id of ids) {
  const context = await browser.newContext({ baseURL: SITE_BASE });
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== SITE_HOST) return route.continue();
    return route.continue({ headers: { ...request.headers(), authorization: \`Bearer \${SITE_TOKEN}\` } });
  });
  const page = await context.newPage();
  await page.goto(\`/?home=\${encodeURIComponent(home)}&panel=photos&hints=off\`);
}
`;

const OVERLAY_WITH_THE_FILTER = OVERLAY_WITHOUT_THE_FILTER.replace(
  'return route.continue({ headers',
  'if (answeredInfrastructure(route, SITE_HOST)) return;\n    return route.continue({ headers',
);

describe('waits/answers-infrastructure', () => {
  it("fails the overlay shots as they opened pages without answering Cloudflare's requests", () => {
    const messages = lint(OVERLAY_WITHOUT_THE_FILTER);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /answeredInfrastructure from infrastructure\.mjs/);
  });

  it('passes the same script with the filter', () => {
    assert.deepEqual(lint(OVERLAY_WITH_THE_FILTER), []);
  });

  it('leaves a page that never goes to the site alone: the visual diff compares two images in one', () => {
    assert.deepEqual(lint('export const SCENE = "canvas:not(.sakuga-fx)";'), []);
    assert.deepEqual(
      lint(
        'const page = await browser.newPage();\nconst result = await page.evaluate(diffInPage, [a, b]);',
      ),
      [],
    );
  });
});

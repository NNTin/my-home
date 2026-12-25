import { TIMEOUT } from './timeouts.mjs';

const RAW = [
  /API error/i,
  /\b(GET|POST|PUT|PATCH|DELETE) \/\S+/,
  /\/api\/\S+/,
  /\bfailed: /,
  /https?:\/\/\S+\?\S+/,
];

export const rawLines = (text) => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => RAW.some((raw) => raw.test(line))),
  ),
];

const overlaps = (a, b) =>
  a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

export const coveredBy = (notice, parts) =>
  notice ? parts.filter((part) => overlaps(notice, part)).map(({ name }) => name) : [];

export const isPaper = (colour) => {
  const [r, g, b, a = 1] = (/rgba?\(([^)]*)\)/.exec(colour)?.[1] ?? '')
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  if (r === undefined || g === undefined || b === undefined) return false;
  return a === 0 || Math.min(r, g, b) >= 230;
};

const HEADER_PARTS = '.page-header, h1, [role="searchbox"], input[type="search"], .topbar';

export async function signedOutLook(page) {
  const seen = await page.evaluate((selector) => {
    const box = (element) => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const notice = document.querySelector('.signed-out');
    const main = document.querySelector('main.app');
    return {
      notice: notice ? box(notice) : null,
      parts: [...document.querySelectorAll(selector)]
        .filter((element) => !notice?.contains(element))
        .map((element) => ({
          name: `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).split(' ')[0]}` : ''}`,
          ...box(element),
        }))
        .filter(({ width, height }) => width > 0 && height > 0),
      text: document.body.innerText,
      backgrounds: [document.body, ...(main ? [main] : [])].map(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    };
  }, HEADER_PARTS);
  return {
    shown: seen.notice !== null && seen.notice.height > 0,
    covered: coveredBy(seen.notice, seen.parts),
    raw: rawLines(seen.text),
    dark: seen.backgrounds.filter((colour) => !isPaper(colour)),
  };
}

export async function looksFinished(page, { check, where, redact, name }) {
  const look = await signedOutLook(page);
  check(
    `${where}: signed out, the notice covers no header of ${name}`,
    look.shown && look.covered.length === 0,
    look.covered.join(', '),
  );
  check(
    `${where}: signed out, ${name} shows no raw request line (it is behind "Details")`,
    look.raw.length === 0,
    look.raw.map(redact).join(' | '),
  );
  check(
    `${where}: signed out, ${name} is on paper, not on the dark backdrop`,
    look.dark.length === 0,
    look.dark.join(', '),
  );
}

export async function catalogueSignedOut(page, { check, where, redact, open, session, notice }) {
  await open('/catalog');
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: TIMEOUT.APPEARS });
  check(
    `${where}: the catalogue says it is signed out too`,
    (await session('signed-out')) && (await notice.isVisible()),
  );
  await looksFinished(page, { check, where, redact, name: 'the catalogue' });
}

export const shownAgain = (page, state) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state === 'hidden');

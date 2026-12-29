import { openPhonePanel } from './smoke-page.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { sheetAt } from './waits.mjs';

const PANELS = [
  { name: 'Views', button: 'Views' },
  { name: 'Photos', button: /^Photos \(/, photo: true },
  { name: 'Furniture', button: 'Furniture controls' },
];

export function linesOf(rects) {
  const lines = [];
  for (const rect of [...rects].sort((a, b) => a.top - b.top)) {
    const last = lines.at(-1);
    if (last && rect.top < last.bottom - 1) last.bottom = Math.max(last.bottom, rect.bottom);
    else lines.push({ top: rect.top, bottom: rect.bottom });
  }
  return lines.length;
}

export const brokenWords = (words) => [
  ...new Set(words.filter(({ rects }) => linesOf(rects) > 1).map(({ text }) => text)),
];

export const drawnOver = (samples) => [
  ...new Set(samples.filter(({ over }) => over !== null).map(({ over }) => over)),
];

export const cutBy = (sheet, controls) =>
  controls
    .filter((box) => {
      const outside =
        box.right <= sheet.left + 1 ||
        box.left >= sheet.right - 1 ||
        box.bottom <= sheet.top + 1 ||
        box.top >= sheet.bottom - 1;
      const inside =
        box.left >= sheet.left - 1 &&
        box.right <= sheet.right + 1 &&
        box.top >= sheet.top - 1 &&
        box.bottom <= sheet.bottom + 1;
      return !outside && !inside;
    })
    .map(({ name }) => name);

export const FIELD_HEIGHT = 44;

export const lowFields = (fields) =>
  fields
    .filter(({ height }) => height < FIELD_HEIGHT - 0.5)
    .map(({ name, height }) => `${name} ${Math.round(height)} px`);

export function readFullSheet() {
  const LABELS =
    'label, legend, h1, h2, h3, button, summary, [role=tab], [role=radio], .field, .toggle, ' +
    '.sk-toggle-row, .sk-slider-row, sakuga-button, sakuga-segmented, sakuga-tabs, sakuga-checkbox';
  const INSIDE = 'sakuga-fold, sakuga-field, sakuga-toggle';
  const SKIPPED = 'select, option, textarea, input, script, style, .chip';
  const sheet = document.querySelector('.sheet');
  const frame = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
  const named = (element) =>
    [element.localName, ...element.classList].join('.') +
    (element.textContent.trim() ? ` "${element.textContent.trim().slice(0, 20)}"` : '');

  const box = sheet.getBoundingClientRect();
  const force = document.createElement('style');
  force.textContent = '.viewer, .viewer * { pointer-events: auto !important }';
  document.head.append(force);
  const samples = [];
  const columns = 12;
  const rows = 16;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const x = box.left + ((column + 0.5) * box.width) / columns;
      const y = box.top + ((row + 0.5) * box.height) / rows;
      const hit = document.elementFromPoint(x, y);
      samples.push({
        x: Math.round(x),
        y: Math.round(y),
        over: hit === null || sheet.contains(hit) ? null : named(hit),
      });
    }
  force.remove();

  const controls = [...document.querySelectorAll('.topbar .hud-mode, .topbar sakuga-button')]
    .map((element) => ({ name: named(element), ...frame(element.getBoundingClientRect()) }))
    .filter(({ left, right, top, bottom }) => right > left && bottom > top);

  let count = 0;
  const split = [];
  const range = document.createRange();
  const read = (node, labelled) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!labelled) return;
      for (const word of node.data.matchAll(/[\p{L}\p{N}]{2,}/gu)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (rects.length === 0) continue;
        count++;
        if (rects.length > 1) split.push({ text: word[0], rects: rects.map(frame) });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(SKIPPED)) return;
    const own = labelled || node.matches(LABELS);
    for (const child of node.childNodes) read(child, own);
    if (node.shadowRoot)
      for (const child of node.shadowRoot.childNodes) read(child, own || node.matches(INSIDE));
  };
  read(sheet, false);

  const fields = [...sheet.querySelectorAll('sakuga-field')]
    .map((field) => {
      const control = field.querySelector('select, input, textarea');
      const { height } = field.getBoundingClientRect();
      return { name: control?.getAttribute('aria-label') ?? named(field.parentElement), height };
    })
    .filter(({ height }) => height > 0);

  return { sheet: frame(box), samples, controls, words: count, split, fields };
}

async function openFilters(page) {
  const fold = page
    .getByRole('region', { name: 'Photos', exact: true })
    .getByRole('group', { name: /^Filter/ });
  const summary = fold.getByRole('button', { name: /^Filter/ }).first();
  if ((await summary.getAttribute('aria-expanded')) !== 'true')
    await summary.tap({ timeout: TIMEOUT.REACTS });
  await fold.getByLabel('Room').waitFor({ timeout: TIMEOUT.REACTS });
}

async function openFirstPhoto(page) {
  const tile = page
    .getByRole('region', { name: 'Photos', exact: true })
    .locator('.thumbnails sakuga-card')
    .first();
  if ((await tile.count()) === 0) return;
  await tile.tap({ timeout: TIMEOUT.REACTS });
  await page.getByRole('group', { name: 'Photo details' }).waitFor({ timeout: TIMEOUT.ANSWER });
}

async function closePhoto(page) {
  const close = page
    .getByRole('group', { name: 'Photo details' })
    .getByRole('button', { name: 'Close photo details' });
  if ((await close.count()) > 0) await close.tap({ timeout: TIMEOUT.REACTS });
}

export async function fullSheetChecks(page, check, held) {
  const quiet = (wait) => wait.catch((error) => console.log(`      (${error.message})`));
  const snap = () =>
    page
      .locator('.sheet')
      .evaluate((sheet) => /sheet-(collapsed|half|full)/.exec(sheet.className)?.[1]);
  for (const { name, button, photo } of PANELS) {
    await openPhonePanel(page, button);
    await quiet(sheetAt(page, 'half'));
    await page.getByRole('button', { name: 'Make the panel larger' }).tap();
    await quiet(sheetAt(page, 'full'));
    check(`${held}: the ${name} sheet opens to the full height`, (await snap()) === 'full');
    const inspect = async (what) => {
      const seen = await page.evaluate(readFullSheet);
      const over = drawnOver(seen.samples);
      check(
        `${held}: nothing is drawn over ${what}`,
        over.length === 0,
        over.slice(0, 3).join(' | '),
      );
      const cut = cutBy(seen.sheet, seen.controls);
      check(
        `${held}: ${what} cuts no control of the top bar in half`,
        cut.length === 0,
        cut.join(' | '),
      );
      const broken = brokenWords(seen.split);
      check(
        `${held}: no label in ${what} breaks inside a word`,
        seen.words > 0 && broken.length === 0,
        broken.length > 0 ? broken.slice(0, 6).join(' | ') : `${seen.words} words`,
      );
      const low = lowFields(seen.fields);
      check(
        `${held}: every field in ${what} is 44 px high`,
        low.length === 0,
        low.length > 0 ? low.slice(0, 6).join(' | ') : `${seen.fields.length} fields`,
      );
    };
    if (photo) {
      await quiet(openFilters(page));
      await inspect(`the full ${name} sheet with the filters open`);
      await quiet(openFirstPhoto(page));
      await inspect(`the full ${name} sheet with a photo's details open`);
    } else await inspect(`the full ${name} sheet`);
    if (photo) await quiet(closePhoto(page));
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await quiet(sheetAt(page, 'collapsed'));
    check(`${held}: Close collapses the full ${name} sheet`, (await snap()) === 'collapsed');
  }
}

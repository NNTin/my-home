import { openPhonePanel } from './smoke-page.mjs';
import { SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { sheetAt } from './waits.mjs';

export const NOTCH = {
  upright: { top: 47, right: 0, bottom: 34, left: 0 },
  'held across': { top: 24, right: 47, bottom: 21, left: 47 },
};

export const PIECE_NAME = 'Bed rest and cushion';

export const SOLID_PIECES = ['Wardrobe', 'Desk', 'Dining table'];

export const solidPiece = (names) => {
  const name = SOLID_PIECES.find((solid) => names.includes(solid));
  return name === undefined ? -1 : names.indexOf(name);
};

export const underTop = (controls, inset) =>
  controls.filter(({ top }) => top < inset - 0.5).map(({ name }) => name);

export const coveredBy = (sheet, controls) =>
  controls
    .filter(({ left, top, right, bottom }) => {
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      return x > sheet.left && x < sheet.right && y > sheet.top && y < sheet.bottom;
    })
    .map(({ name }) => name);

export const crossesSheet = (sheet, box, side) =>
  side ? box.right > sheet.left + 1 : box.bottom > sheet.top + 1;

export const overlapping = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

export const wholeName = ({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth + 1;

export function readControls() {
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
    'textarea:not([disabled]), [tabindex]';
  const sheet = document.querySelector('.sheet');
  const up = (element) => element.parentElement ?? element.getRootNode().host ?? null;
  const within = (element, test) => {
    for (let at = element; at; at = up(at)) if (test(at)) return true;
    return false;
  };
  const named = (element) =>
    [element.localName, ...element.classList].join('.') +
    (element.getAttribute('aria-label')
      ? ` "${element.getAttribute('aria-label').slice(0, 30)}"`
      : element.textContent.trim()
        ? ` "${element.textContent.trim().slice(0, 20)}"`
        : '');
  const all = [];
  const walk = (root) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.matches(FOCUSABLE) && element.tabIndex >= 0) all.push(element);
      if (element.shadowRoot) walk(element.shadowRoot);
    }
  };
  walk(document);
  const frame = (element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { name: named(element), left, top, right, bottom };
  };
  const shown = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 3 && box.height > 3 && element.checkVisibility({ visibilityProperty: true });
  };
  const live = all.filter((e) => shown(e) && !within(e, (at) => at.hasAttribute?.('inert')));
  const outside = live.filter((e) => !within(e, (at) => at === sheet));
  const titles = [...document.querySelectorAll('.sheet-header h2, .hud-mode')].filter(shown);
  return {
    sheet: sheet && frame(sheet),
    side: sheet?.classList.contains('sheet-side') ?? false,
    outside: outside.map(frame),
    seen: [...live, ...titles.filter((e) => !within(e, (at) => at.hasAttribute?.('inert')))].map(
      frame,
    ),
  };
}

export function readHints() {
  const hints = document.querySelector('.hints');
  const close = hints?.querySelector('.hints-ok');
  if (!close) return undefined;
  const force = document.createElement('style');
  force.textContent =
    '.viewer, .viewer * { pointer-events: auto !important } ' +
    '.viewer-toast::part(toast), .viewer-toast::part(close) { pointer-events: auto !important }';
  document.head.append(force);
  const box = close.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  force.remove();
  const ours = (element) => {
    for (let at = element; at; at = at.parentElement ?? at.getRootNode().host)
      if (at === hints) return true;
    return false;
  };
  return {
    clear: hit !== null && ours(hit),
    over: hit && !ours(hit) ? [hit.localName, ...hit.classList].join('.') : null,
  };
}

export function readPieceBar({ name, scene }) {
  const bar = document.querySelector('.item-toolbar-float .item-toolbar');
  const label = bar?.querySelector('.item-toolbar-name');
  const text = label?.firstChild;
  const frame = (element) => {
    if (!element) return undefined;
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const badge = document.querySelector('.edit-badge');
  const chip = badge?.shadowRoot?.querySelector('[part~="chip"]') ?? badge;
  const float = bar?.closest('.item-toolbar-float');
  const canvas = document.querySelector(scene);
  const seen = {
    badge: frame(chip),
    walk: frame(document.querySelector('.hud-walk')),
    width: window.innerWidth,
    placed: {
      anchor: float?.dataset.anchor,
      r3fSize: float?.dataset.view,
      canvas: canvas && `${canvas.clientWidth}x${canvas.clientHeight}`,
      dpr: window.devicePixelRatio,
      view: document.documentElement.dataset.appView,
    },
  };
  if (!text || text.nodeType !== Node.TEXT_NODE) return seen;
  const before = text.data;
  text.data = name;
  const read = {
    ...seen,
    bar: frame(bar),
    scrollWidth: label.scrollWidth,
    clientWidth: label.clientWidth,
    shown: label.textContent,
  };
  text.data = before;
  return read;
}

async function emulateNotch(page, insets) {
  const cdp = await page.context().newCDPSession(page);
  const send = (to) =>
    cdp.send('Emulation.setSafeAreaInsetsOverride', {
      insets: {
        top: to.top,
        topMax: to.top,
        left: to.left,
        leftMax: to.left,
        bottom: to.bottom,
        bottomMax: to.bottom,
        right: to.right,
        rightMax: to.right,
      },
    });
  await send(insets);
  return async () => {
    await send({ top: 0, right: 0, bottom: 0, left: 0 });
    await cdp.detach();
  };
}

const sheetStill = (page) =>
  page.waitForFunction(
    () => document.querySelector('.sheet')?.getAnimations().length === 0,
    undefined,
    {
      timeout: TIMEOUT.REACTS,
    },
  );

export async function phoneLayoutChecks(page, check, held) {
  const quiet = (wait) => wait.catch((error) => console.log(`      (${error.message})`));
  const inset = NOTCH[held];
  const restore = await emulateNotch(page, inset);
  try {
    const closed = underTop((await page.evaluate(readControls)).seen, inset.top);
    check(
      `${held}: nothing lies under the top inset of ${inset.top} px, the sheet closed`,
      closed.length === 0,
      closed.slice(0, 4).join(' | '),
    );

    await openPhonePanel(page, 'Views');
    await quiet(sheetAt(page, 'half'));
    await page.getByRole('button', { name: 'Make the panel larger' }).tap();
    await quiet(sheetAt(page, 'full'));
    await quiet(sheetStill(page));
    const full = await page.evaluate(readControls);
    const under = underTop(full.seen, inset.top);
    check(
      `${held}: nothing lies under the top inset of ${inset.top} px, the sheet full`,
      under.length === 0,
      under.slice(0, 4).join(' | '),
    );
    const covered = full.sheet ? coveredBy(full.sheet, full.outside) : ['no sheet'];
    check(
      `${held}: no control a full sheet covers takes the focus`,
      covered.length === 0,
      covered.slice(0, 4).join(' | '),
    );

    if (!full.side) {
      await page.getByRole('button', { name: 'Make the panel smaller' }).tap();
    }
    const trigger = page.getByRole('button', { name: /^Level: / });
    await trigger.tap();
    const switcher = page.getByRole('radiogroup', { name: 'Show up to level' });
    await quiet(switcher.waitFor({ timeout: TIMEOUT.REACTS }));
    await quiet(sheetAt(page, 'half'));
    await quiet(sheetStill(page));
    const box = await switcher.boundingBox();
    const sheet = await page.locator('.sheet').boundingBox();
    const frame = (b) => b && { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
    check(
      `${held}: the open level switcher stays beside the sheet`,
      Boolean(box && sheet) && !crossesSheet(frame(sheet), frame(box), full.side),
      box && sheet
        ? `switcher ${Math.round(box.x)}–${Math.round(box.x + box.width)} × ${Math.round(box.y)}–${Math.round(box.y + box.height)}, sheet from ${Math.round(full.side ? sheet.x : sheet.y)}`
        : 'not open',
    );
    if (box) await trigger.tap();
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await quiet(sheetAt(page, 'collapsed'));
  } finally {
    await restore();
  }
}

export async function firstRunHintsChecks(page, check) {
  const hints = page.getByRole('complementary', { name: 'How to use the viewer' });
  check('the first-run hints show', await hints.isVisible());
  const hintScroll = await hints.evaluate((panel) => {
    const copy = panel.querySelector('ul');
    const style = window.getComputedStyle(copy);
    return {
      x: copy.scrollWidth - copy.clientWidth,
      y: copy.scrollHeight - copy.clientHeight,
      panelOverflow: window.getComputedStyle(panel).overflow,
      thumb: style.scrollbarColor,
      width: style.scrollbarWidth,
    };
  });
  check(
    'the phone hints fit their copy and have no empty scroll area',
    hintScroll.x <= 1 && hintScroll.y <= 1 && hintScroll.panelOverflow === 'clip',
    JSON.stringify(hintScroll),
  );
  check(
    'the hints copy uses the shared scrollbar theme when space is limited',
    hintScroll.thumb !== 'auto' && hintScroll.width === 'thin',
    JSON.stringify(hintScroll),
  );
  const seen = await page.evaluate(readHints);
  check(
    'on first run nothing covers the hints’ close control',
    seen?.clear === true,
    seen ? (seen.over ?? '') : 'no hints',
  );
  await hints.getByRole('button', { name: 'Close the hints' }).tap();
  await hints.waitFor({ state: 'detached', timeout: TIMEOUT.REACTS }).catch(() => {});
  check('the ✕ closes the hints', (await hints.count()) === 0);
}

export async function pieceBarChecks(page, check) {
  const seen = await page.evaluate(readPieceBar, { name: PIECE_NAME, scene: SCENE });
  check(
    `the piece bar shows a ${PIECE_NAME.length}-character name whole at ${seen.width} px`,
    seen.bar !== undefined && seen.shown === PIECE_NAME && wholeName(seen),
    seen.bar ? `${seen.scrollWidth} of ${seen.clientWidth} px` : 'no piece bar',
  );
  check(
    'the piece bar stays on the screen',
    seen.bar !== undefined && seen.bar.left >= 0 && seen.bar.right <= seen.width,
    seen.bar
      ? `${Math.round(seen.bar.left)}–${Math.round(seen.bar.right)} px, ${JSON.stringify(seen.placed)}`
      : 'no piece bar',
  );
  check(
    'the Edit mode badge clears Walk',
    seen.badge !== undefined && seen.walk !== undefined && !overlapping(seen.badge, seen.walk),
    JSON.stringify({ badge: seen.badge, walk: seen.walk }),
  );
}

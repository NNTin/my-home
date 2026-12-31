import { TIMEOUT } from './timeouts.mjs';
import { frameReadout, settleReadout } from './settle-readout.mjs';

export const WALK_HUD = '[data-testid=walk-hud]';

const readStates = () =>
  Object.fromEntries(
    [...document.documentElement.attributes]
      .filter(({ name }) => name.startsWith('data-app-'))
      .map(({ name, value }) => [name.slice('data-app-'.length), value]),
  );

const readFigure = () => {
  const hud = document.querySelector('[data-testid=walk-hud]');
  if (!hud) return undefined;
  const { x, y, z, yaw, pitch, level } = hud.dataset;
  return {
    x: Number(x),
    y: Number(y),
    z: Number(z),
    yaw: Number(yaw),
    pitch: Number(pitch),
    level: level ?? '',
    still: document.documentElement.getAttribute('data-app-figure') === 'still',
  };
};

export const appStates = (page) => page.evaluate(readStates);

export const reacted = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );

export const figure = (page) => page.evaluate(readFigure);

async function shown(page, show) {
  try {
    return JSON.stringify(await page.evaluate(show));
  } catch (error) {
    return `unreadable (${error.message.split('\n')[0]})`;
  }
}

export async function until(page, what, predicate, arg, options = {}) {
  const { timeout = TIMEOUT.APPEARS, show = readStates, polling } = options;
  try {
    await page.waitForFunction(predicate, arg, { timeout, ...(polling && { polling }) });
  } catch (error) {
    throw new Error(`waited ${timeout} ms for ${what}; it was ${await shown(page, show)}`, {
      cause: error,
    });
  }
}

export function stateIs(page, name, values, options = {}) {
  const wanted = [values].flat();
  return until(
    page,
    options.what ?? `data-app-${name} to be ${wanted.join(' or ')}`,
    ([attribute, list]) => list.includes(document.documentElement.getAttribute(attribute)),
    [`data-app-${name}`, wanted.map((value) => (value === undefined ? null : value))],
    options,
  );
}

async function explained(page, before, wait) {
  try {
    await wait();
  } catch (error) {
    if (!error.message.startsWith('waited ')) throw error;
    error.message = `${error.message}; ${settleReadout(before, await frameReadout(page))}`;
    throw error;
  }
}

export async function settled(page, { tier, timeout = TIMEOUT.SETTLE } = {}) {
  await reacted(page);
  const before = await frameReadout(page);
  await explained(page, before, () =>
    stateIs(page, 'view', 'settled', { what: 'the 3D view to settle', timeout }),
  );
  if (tier)
    await explained(page, before, () =>
      stateIs(page, 'tier', tier, { what: `the ${tier} tier on screen`, timeout }),
    );
}

export const saved = (page, { timeout = TIMEOUT.ANSWER } = {}) =>
  stateIs(page, 'save', 'saved', { what: 'the placements to be saved', timeout });

export const curtainsStill = (page, { timeout = TIMEOUT.REACTS } = {}) =>
  stateIs(page, 'curtains', 'still', { what: 'the curtains to come to rest', timeout });

export const mapIs = (page, state, { timeout = TIMEOUT.REACTS } = {}) =>
  stateIs(page, 'map', state === 'closed' ? ['closed', undefined] : state, {
    what: `the map to be ${state}`,
    timeout,
  });

export const sheetAt = (page, snap, { timeout = TIMEOUT.REACTS } = {}) =>
  stateIs(page, 'sheet', snap, { what: `the sheet to rest at ${snap}`, timeout });

export const panelAtRest = (page, label, { timeout = TIMEOUT.REACTS } = {}) =>
  until(
    page,
    `the ${label} panel to come to rest`,
    (name) => {
      const panel = document.querySelector(`[role=region][aria-label="${name}"]`);
      return panel !== null && panel.style.transform === '';
    },
    label,
    { timeout },
  );

export const chunkLoaded = (page, chunk, { timeout = TIMEOUT.APPEARS } = {}) =>
  until(
    page,
    `the lazy chunk ${chunk} to load`,
    (name) =>
      (document.documentElement.getAttribute('data-app-chunks') ?? '').split(' ').includes(name),
    chunk,
    { timeout },
  );

let conditions = 0;

export function figureCondition(predicate, arg = null) {
  conditions += 1;
  const key = JSON.stringify(`__figureCondition${process.pid}.${conditions}`);
  return `(() => {
    const state = (globalThis[${key}] ??= {});
    const figure = (${readFigure})();
    return figure !== undefined && (${predicate})(figure, ${JSON.stringify(arg)}, state);
  })()`;
}

export function figureAt(page, what, predicate = () => true, arg = null, options = {}) {
  const expression = `(() => {
    const figure = (${readFigure})();
    return figure !== undefined && figure.still && (${predicate})(figure, ${JSON.stringify(arg)});
  })()`;
  return until(page, `the walk figure to stand still ${what}`, expression, undefined, {
    timeout: options.timeout ?? TIMEOUT.ANSWER,
    show: readFigure,
  });
}

export const figureStill = (page, options) => figureAt(page, 'anywhere', undefined, null, options);

export async function holding(page, key, what, predicate, arg, options = {}) {
  const {
    press = () => page.keyboard.down(key),
    release = () => page.keyboard.up(key),
    ...rest
  } = options;
  await press();
  try {
    await until(page, `${what} while ${key} is held`, predicate, arg, {
      timeout: TIMEOUT.ANSWER,
      ...rest,
    });
  } finally {
    await release();
  }
}

export function watchDuring(page, ms, sample) {
  const expression = `new Promise((resolve) => {
    const read = ${sample};
    const first = read();
    let last = first;
    let changes = 0;
    const start = performance.now();
    const step = () => {
      const now = read();
      if (JSON.stringify(now) !== JSON.stringify(last)) changes += 1;
      last = now;
      if (performance.now() - start >= ${Number(ms)}) resolve({ first, last, changes });
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  })`;
  return page.evaluate(expression);
}

export async function drawnDuring(page, ms, counter) {
  const { first, last } = await watchDuring(page, ms, counter);
  return last - first;
}

const unshownImages = () => {
  const inView = (element) => {
    const r = element.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.top < window.innerHeight &&
      r.left < window.innerWidth
    );
  };
  const loading = [...document.images]
    .filter(inView)
    .filter((image) => !(image.complete && image.naturalWidth > 0))
    .map((image) => image.currentSrc || image.src);
  const thumbnails = [
    ...document.querySelectorAll('.catalog-thumb:not(.finish-swatch), .type-thumb'),
  ]
    .filter(inView)
    .filter((thumb) => !thumb.querySelector('img')).length;
  return { loading, thumbnails };
};

export const imagesShown = async (page, { timeout = TIMEOUT.APPEARS } = {}) => {
  await reacted(page);
  return until(
    page,
    'every image in view to load and every catalogue card in view to show its thumbnail',
    `(() => { const left = (${unshownImages})(); return left.loading.length === 0 && left.thumbnails === 0; })()`,
    undefined,
    { timeout, show: unshownImages },
  );
};

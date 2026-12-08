import { TIMEOUT } from './timeouts.mjs';

export async function openPhonePanel(page, name) {
  const trigger = page.getByRole('button', { name: 'Tools', exact: true });
  const tools = page.getByRole('region', { name: 'Tools' });
  await trigger.tap();
  try {
    await tools.waitFor({ timeout: TIMEOUT.REACTS });
  } catch (error) {
    const state = await page
      .evaluate(() => ({
        pressed: [...document.querySelectorAll('.hud-tools')].map((el) =>
          el.getAttribute('aria-pressed'),
        ),
        dialogs: [...document.querySelectorAll('dialog[open]')].map((el) =>
          el.getAttribute('aria-labelledby'),
        ),
        focused:
          document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
        sheet: document.documentElement.dataset.appSheet,
      }))
      .catch(() => undefined);
    throw new Error(
      `${error.message}\nTools on timeout: ${JSON.stringify(state) ?? 'unavailable'}`,
      {
        cause: error,
      },
    );
  }
  await tools.getByRole('button', { name }).tap();
}

function describeScreen() {
  const named = (el) =>
    el.getAttribute('aria-label') ??
    el.getAttribute('aria-labelledby') ??
    el.textContent?.trim().slice(0, 40) ??
    el.tagName;
  const visible = (el) => el.getClientRects().length > 0;
  return {
    dialogs: [...document.querySelectorAll('dialog[open]')].map(named),
    regions: [...document.querySelectorAll('[role="region"]')].filter(visible).map(named),
    focused: document.activeElement ? named(document.activeElement) : undefined,
    sheet: document.documentElement.dataset.appSheet,
    buttons: [...document.querySelectorAll('button, [role="button"]')]
      .filter(visible)
      .map(named)
      .slice(0, 40),
  };
}

export async function closeWithLastScreen(browser, page) {
  if (page && !page.isClosed()) {
    const screen = await page.evaluate(describeScreen).catch(() => undefined);
    console.log(`last screen ${JSON.stringify(screen) ?? 'unavailable'}`);
  }
  await browser.close();
}

export async function withScreen(page, step) {
  try {
    return await step();
  } catch (error) {
    const screen = await page.evaluate(describeScreen).catch(() => undefined);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\nScreen on failure: ${JSON.stringify(screen) ?? 'unavailable'}`, {
      cause: error,
    });
  }
}

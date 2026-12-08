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

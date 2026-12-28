import { TIMEOUT } from './timeouts.mjs';

export async function cutawayControlChecks(page, check, { phone, where, perf, settled }) {
  const views = page.getByRole('group', { name: 'Views', exact: true });
  const focus = views.getByRole('switch', { name: 'Apartment focus', exact: true });
  if ((await focus.count()) === 0) {
    console.log(`skip  Apartment focus ${where}: a build before the switch`);
  } else {
    const state = async () =>
      `${await focus.getAttribute('aria-checked')} ${new URL(page.url()).searchParams.get('apartment')}`;
    const flip = async () => {
      const frames = (await perf())?.frames ?? 0;
      await focus.scrollIntoViewIfNeeded();
      await focus.focus();
      await page.keyboard.press('Space');
      await page
        .waitForFunction((n) => (window.__myHomePerf?.().frames ?? 0) > n, frames, {
          timeout: TIMEOUT.SETTLE,
        })
        .catch(() => undefined);
      return settled('fast');
    };
    check(
      `${where}: a cutaway link opens with Apartment focus on`,
      (await state()) === 'true on',
      await state(),
    );
    check(
      `${where}: Space switches Apartment focus off: the address says so and the view settles`,
      (await flip()) && (await state()) === 'false off',
      await state(),
    );
    check(`${where}: and on again`, (await flip()) && (await state()) === 'true on', await state());
  }

  if ((await views.getByLabel('Level', { exact: true }).count()) > 0) {
    console.log(`skip  the cutaway's level on the level button ${where}: a build before #907`);
  } else {
    const levelChip = page.getByRole('button', { name: /^Level: / });
    const ground = page
      .getByRole('radiogroup', { name: 'Show up to level' })
      .getByRole('radio', { name: 'Ground floor', exact: true });
    await (phone ? levelChip.tap() : levelChip.click());
    await (phone ? ground.tap() : ground.click());
    await page
      .waitForFunction(
        () => new URLSearchParams(window.location.search).get('level') === 'ground-floor',
        {
          timeout: TIMEOUT.REACTS,
        },
      )
      .catch(() => undefined);
    const address = new URL(page.url()).searchParams;
    check(
      `${where}: the level button moves the cutaway to the ground floor, and the address follows`,
      address.get('view') === 'cutaway' &&
        address.get('level') === 'ground-floor' &&
        (await levelChip.getAttribute('aria-label')) === 'Level: Ground floor',
      page.url().replace(/^[^?]*/, ''),
    );
  }
}

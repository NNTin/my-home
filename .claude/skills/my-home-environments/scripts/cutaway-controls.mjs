import { TIMEOUT } from './timeouts.mjs';

// On a desktop the open level switcher takes the place of the Views panel, so the panel is
// opened again, as a person would, before its views are pressed; a phone keeps it in its sheet.
async function reopenViews(page) {
  const button = page.getByRole('button', { name: 'Views', exact: true });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
}

export async function cutawayControlChecks(page, check, { phone, where }) {
  const views = page.getByRole('group', { name: 'Views', exact: true });
  if ((await views.getByRole('switch', { name: 'Apartment focus', exact: true }).count()) > 0) {
    console.log(`skip  the cutaway without a focus switch ${where}: a build before #1079`);
  } else {
    check(
      `${where}: a cutaway has no focus switch, and its address no apartment=`,
      !new URL(page.url()).searchParams.has('apartment'),
      page.url().replace(/^[^?]*/, ''),
    );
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

    if (!phone) await reopenViews(page);
    const press = async (name) => {
      const radio = views.getByRole('radio', { name, exact: true });
      await radio.scrollIntoViewIfNeeded();
      await (phone ? radio.tap() : radio.click());
    };
    await press('Free');
    await page
      .waitForFunction(() => !new URLSearchParams(window.location.search).has('view'), {
        timeout: TIMEOUT.REACTS,
      })
      .catch(() => undefined);
    const freed = (await levelChip.getAttribute('aria-label')) === 'Level: Ground floor';
    await press('Cutaway');
    await page
      .waitForFunction(
        () => new URLSearchParams(window.location.search).get('view') === 'cutaway',
        { timeout: TIMEOUT.REACTS },
      )
      .catch(() => undefined);
    check(
      `${where}: "Free" keeps the ground floor on the level button, and "Cutaway" opens on it`,
      freed && new URL(page.url()).searchParams.get('level') === 'ground-floor',
      page.url().replace(/^[^?]*/, ''),
    );
  }
}

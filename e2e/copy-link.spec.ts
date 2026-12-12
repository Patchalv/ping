import { type Browser, expect, type Page, test } from '@playwright/test';
import { SEED, signIn, useOwnClientIp } from './support';

useOwnClientIp();

/** Another Staff member, signed in in their own browser context with their own address. */
async function signedInAs(browser: Browser, email: string, octet: number): Promise<Page> {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'fly-client-ip': `198.51.100.${octet}` },
  });
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}

/** Starts a Thread in Front desk through the composer and returns its panel. */
async function startThread(page: Page, title: string) {
  await page.goto(`/channels/${SEED.frontDesk}`);
  await page.getByRole('button', { name: 'New Thread' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Thread' });
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Start Thread' }).click();
  await expect(dialog).toBeHidden();
  return page.getByRole('region', { name: title });
}

async function sendThreadResponse(page: Page, panel: ReturnType<Page['getByRole']>, text: string) {
  await panel.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type(text);
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(
    panel.getByRole('region', { name: 'Thread Responses' }).getByText(text),
  ).toBeVisible();
}

test('a member copies a Thread Response link, shares it in another Thread, and it opens in place', async ({
  page,
  browser,
  baseURL,
}) => {
  const run = `${test.info().project.name} ${Date.now()}`;
  const sharedTitle = `Boiler ${run}`;
  const sharedText = `The boiler is fixed ${run}.`;

  // Jordi starts the Thread and responds to it.
  // Its own address per project and repeat, clear of the other specs' (10 to 21).
  const info = test.info();
  const octet = (info.project.name === 'phone' ? 140 : 40) + info.repeatEachIndex + info.retry * 50;
  const jordi = await signedInAs(browser, 'jordi.puig@example.com', octet);
  const jordiPanel = await startThread(jordi, sharedTitle);
  await sendThreadResponse(jordi, jordiPanel, sharedText);
  const sharedUrl = jordi.url();

  // Laura can't edit or delete Jordi's posts, but still gets the menu, with only Copy link.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page, 'laura.gomez@example.com');
  await page.goto(sharedUrl);
  const shared = page.getByRole('region', { name: sharedTitle });
  await shared.getByRole('button', { name: 'Thread actions' }).click();
  const threadMenu = page.getByRole('menu', { name: 'Thread actions' });
  await expect(threadMenu.getByRole('menuitem')).toHaveText(['Copy link']);
  await page.keyboard.press('Escape');
  await expect(threadMenu).toBeHidden();

  const responses = shared.getByRole('region', { name: 'Thread Responses' });
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  const responseMenu = page.getByRole('menu', { name: 'Thread Response actions' });
  await expect(responseMenu.getByRole('menuitem')).toHaveText(['Copy link']);
  await responseMenu.getByRole('menuitem', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();

  // The Thread Response link is absolute: the Thread's URL and the Thread Response.
  // A string, not a function: the e2e project has no DOM types.
  const link = await page.evaluate<string>('navigator.clipboard.readText()');
  expect(link).toMatch(
    new RegExp(`^${baseURL}${new URL(sharedUrl).pathname}\\?response=[0-9a-f-]{36}$`),
  );
  const responseId = new URL(link).searchParams.get('response');

  // Laura pastes it into a Thread Response in another Thread.
  const other = await startThread(page, `Rota ${run}`);
  await other.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type('Check this out: ');
  await page.keyboard.press('ControlOrMeta+v');
  await other.getByRole('button', { name: 'Send' }).click();
  const pasted = other.getByRole('region', { name: 'Thread Responses' }).getByRole('link');
  await expect(pasted).toHaveAttribute('href', link);

  // Clicking it opens the shared Thread in this tab, at the marked Thread Response.
  await pasted.click();
  await expect(page).toHaveURL(link);
  expect(page.context().pages()).toHaveLength(1);
  const target = page.locator(`#thread-response-${responseId}`);
  await expect(target).toContainText(sharedText);
  await expect(target).toBeInViewport();
  await expect(target).toHaveClass(/ring-1/);
});

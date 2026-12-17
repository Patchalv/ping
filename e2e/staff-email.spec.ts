import { randomUUID } from 'node:crypto';
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import { linkFor } from './outbox';
import { PASSWORD, signIn, signInHere, useOwnClientIp } from './support';

useOwnClientIp();

/** The browser contexts a test opened for other people, closed once it ends. */
const contexts: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

/** A browser of its own, with its own client IP, for a second person. */
async function ownBrowser(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({
    ...testInfo.project.use,
    extraHTTPHeaders: {
      'fly-client-ip': `10.2.${testInfo.workerIndex % 250}.${Math.floor(Math.random() * 250) + 1}`,
    },
  });
  contexts.push(context);
  return context.newPage();
}

/** The Manage menu on someone's row of the Staff members screen. */
async function openManage(page: Page, name: string) {
  await page
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Manage' })
    .click();
}

test('an Admin changes a Member’s email: the link changes it, and the Member signs in with it', async ({
  page,
  browser,
}, testInfo) => {
  const id = randomUUID().slice(0, 8);
  const name = `Rosa ${id}`;
  const oldEmail = `rosa-${id}@example.test`;
  const newEmail = `rosa-new-${id}@example.test`;

  // Marta invites Rosa, who joins and stays signed in on her own browser.
  await signIn(page, 'marta.ruiz@example.com');
  await page.goto('/staff');
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  const invite = page.getByRole('dialog', { name: 'Invite a Staff member' });
  await invite.getByLabel('Name').fill(name);
  await invite.getByLabel('Email').fill(oldEmail);
  await invite.getByRole('button', { name: 'Send invite' }).click();
  await expect(invite).toBeHidden();
  const rosa = await ownBrowser(browser, testInfo);
  await rosa.goto(await linkFor(oldEmail, '/accept-invite'));
  await rosa.getByLabel('Password').fill(PASSWORD);
  await rosa.getByRole('button', { name: 'Set password and join' }).click();
  await expect(rosa.getByRole('button', { name: `Account: ${name}` })).toBeVisible();

  // Marta changes Rosa's email from her row's Manage menu.
  await page.reload();
  await openManage(page, name);
  await page.getByRole('menuitem', { name: 'Change email…' }).click();
  const dialog = page.getByRole('dialog', { name: `Change ${name}’s email` });
  await expect(dialog).toContainText(`Their email is ${oldEmail}.`);
  await dialog.getByLabel('New email').fill(newEmail);
  await dialog.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByText(`Link sent to ${newEmail}`)).toBeVisible();
  await expect(dialog).toBeHidden();

  // The link is opened somewhere nobody is signed in.
  const opener = await ownBrowser(browser, testInfo);
  await opener.goto(await linkFor(newEmail, '/confirm-email'));
  await opener.getByRole('button', { name: 'Confirm new email' }).click();
  await expect(opener.getByRole('heading', { name: 'Your email is changed' })).toBeVisible();
  await expect(opener.getByRole('status')).toContainText(newEmail);

  // Rosa was signed out everywhere, and signs in with the new email.
  await rosa.reload();
  await expect(rosa.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
  await signInHere(rosa, newEmail);
  await expect(rosa.getByRole('button', { name: `Account: ${name}` })).toBeVisible();

  // Once Rosa is an Admin, her email can't be changed from here, and the menu says why.
  await page.reload();
  await openManage(page, name);
  await page.getByRole('menuitem', { name: 'Make Admin' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: name }).getByText('Admin', { exact: true }),
  ).toBeVisible();
  await openManage(page, name);
  await page.getByRole('menuitem', { name: 'Change email' }).hover();
  await expect(page.getByText('Admins change their own email from their profile.')).toBeVisible();
});

test('a Deactivated Staff member’s menu says to reactivate them before changing their email', async ({
  page,
}) => {
  await signIn(page, 'marta.ruiz@example.com');
  await page.goto('/staff');
  await openManage(page, 'Carlos Vidal');
  await expect(page.getByRole('menuitem', { name: 'Reactivate' })).toBeVisible();
  const changeEmail = page.getByRole('menuitem', { name: 'Change email' });
  await expect(changeEmail).toHaveAttribute('aria-disabled', 'true');
  await changeEmail.hover();
  await expect(
    page.getByText('You can’t change a Deactivated Staff member’s email. Reactivate them first.'),
  ).toBeVisible();
});

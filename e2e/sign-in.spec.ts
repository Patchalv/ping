import { expect, test } from '@playwright/test';
import { PASSWORD, signIn, useOwnClientIp } from './support';

useOwnClientIp();

test('a Staff member signs in, sees their name, and signs out', async ({ page }) => {
  await signIn(page, 'jordi.puig@example.com');

  // Hold the session check the reload starts: until it answers, the page says it is
  // loading and never shows the sign-in page.
  let answerSession = () => {};
  const sessionHeld = new Promise<void>((resolve) => {
    answerSession = resolve;
  });
  await page.route(
    '**/api/auth/get-session*',
    async (route) => {
      await sessionHeld;
      await route.continue();
    },
    { times: 1 },
  );
  await page.reload();
  // The spinner fades in after a delay: once it shows, the sign-in page has had time to.
  await expect(page.getByRole('status', { name: 'Loading Ping' })).toHaveCSS('opacity', '1');
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeHidden();
  answerSession();
  const account = page.getByRole('button', { name: 'Account: Jordi Puig' });
  await expect(account).toBeVisible();

  await account.click();
  await expect(page.getByText('jordi.puig@example.com')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
});

test('a wrong password is refused', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('laura.gomez@example.com');
  await page.getByLabel('Password').fill('not-the-right-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That email and password don’t match.');
});

test('an empty sign-in says what is missing and focuses it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const email = page.getByLabel('Email');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAccessibleDescription('Enter your email address.');
  await expect(email).toBeFocused();
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription('Enter your password.');

  await email.fill('laura');
  await expect(email).toHaveAccessibleDescription('Enter an email address like name@example.com.');
});

test('signing in without a connection says so and lets the Staff member retry', async ({
  page,
}) => {
  await page.goto('/');
  await page.route('**/api/auth/sign-in/email', (route) => route.abort());
  await page.getByLabel('Email').fill('laura.gomez@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Can’t reach Ping. Try again.');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});

test('a Deactivated Staff member is refused', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('carlos.vidal@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'You’ve been Deactivated in Ping. Ask a Ping Admin.',
  );
  await expect(page.getByRole('heading', { name: 'Sign in to Ping' })).toBeVisible();
});

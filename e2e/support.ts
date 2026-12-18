import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';

// Seeded by apps/server/src/db/seed.ts.
export const PASSWORD = 'ping-local-dev-password';
export const SEED = {
  frontDesk: '00000000-0000-4000-8000-000000000101',
  owners: '00000000-0000-4000-8000-000000000102',
  teaching: '00000000-0000-4000-8000-000000000103',
} as const;

/**
 * Locally nothing sets Fly-Client-IP, so Better Auth's sign-in rate limiter would put
 * every test in one shared bucket. Each test gets its own address, as on Fly. The counter
 * is shared by every spec file in the worker, so two files never hand out the same one.
 */
let nextIp = 1;
export function useOwnClientIp(): void {
  test.beforeEach(async ({ page }, testInfo) => {
    // Each worker has its own block, so a retried worker (a new index) never reuses one.
    const block = testInfo.workerIndex % 250;
    const octet = nextIp++ % 250;
    await page.setExtraHTTPHeaders({ 'fly-client-ip': `10.0.${block}.${octet + 1}` });
  });
}

export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/');
  await signInHere(page, email);
}

/** Signs in on the sign-in page already showing, without a page load. */
export async function signInHere(page: Page, email: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /^Account: / })).toBeVisible();
}

/**
 * Another Staff member, signed in in their own browser context with their own address.
 * Addresses come from 10.3.<worker>.<n>: clear of useOwnClientIp()'s 10.0 range and of
 * the 10.1 and 10.2 ranges live-updates.spec.ts and staff-email.spec.ts pick. The counter
 * runs across every project, repeat and spec file in the worker, and a retry gets a new
 * worker index, so no two contexts share Better Auth's sign-in rate-limit bucket.
 */
let nextOtherStaffIp = 0;
export async function signedInAs(browser: Browser, email: string): Promise<Page> {
  const block = test.info().workerIndex % 250;
  const octet = (nextOtherStaffIp++ % 250) + 1;
  const context = await browser.newContext({
    extraHTTPHeaders: { 'fly-client-ip': `10.3.${block}.${octet}` },
  });
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}

/**
 * Starts a Thread in Front desk through the composer and returns its panel. A description,
 * if given, is typed into the Description field.
 */
export async function startThread(
  page: Page,
  title: string,
  { description }: { description?: string } = {},
): Promise<Locator> {
  await page.goto(`/channels/${SEED.frontDesk}`);
  await page.getByRole('button', { name: 'New Thread' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Thread' });
  await dialog.getByLabel('Title').fill(title);
  if (description !== undefined) {
    await dialog.getByRole('textbox', { name: 'Description' }).click();
    await page.keyboard.type(description);
  }
  await dialog.getByRole('button', { name: 'Start Thread' }).click();
  await expect(dialog).toBeHidden();
  return page.getByRole('region', { name: title });
}

/** Sends a Thread Response from a Thread's panel and waits for it to show. */
export async function sendThreadResponse(page: Page, panel: Locator, text: string): Promise<void> {
  await panel.getByRole('textbox', { name: 'Thread Response' }).click();
  await page.keyboard.type(text);
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(
    panel.getByRole('region', { name: 'Thread Responses' }).getByText(text),
  ).toBeVisible();
}

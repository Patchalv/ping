import { expect, test } from '@playwright/test';
import {
  SEED,
  sendThreadResponse,
  signedInAs,
  signIn,
  startThread,
  useOwnClientIp,
} from './support';

useOwnClientIp();

test('a member sends, edits and deletes their own Thread Response', async ({ page }) => {
  const title = `Plumber ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  const panel = await startThread(page, title);

  // An empty Thread Response is caught, shown on the editor and focused.
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText('Write something before sending.')).toBeVisible();
  await expect(panel.getByRole('textbox', { name: 'Thread Response' })).toBeFocused();

  await page.keyboard.type('Booked for 3pm.');
  await panel.getByRole('button', { name: 'Send' }).click();
  const responses = panel.getByRole('region', { name: 'Thread Responses' });
  await expect(responses.getByText('Booked for 3pm.')).toBeVisible();
  // The composer starts again empty.
  await expect(panel.getByRole('textbox', { name: 'Thread Response' })).toHaveText('');

  // The row counts it.
  const row = page
    .getByRole('region', { name: 'Threads' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(row.getByText('1 Thread Response')).toBeVisible();

  // Edit: marked "edited".
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await responses.getByRole('textbox', { name: 'Edit Thread Response' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Booked for 4pm.');
  await responses.getByRole('button', { name: 'Save' }).click();
  await expect(responses.getByText('Booked for 4pm.')).toBeVisible();
  await expect(responses.getByText('edited', { exact: true })).toBeVisible();

  // Delete: a placeholder stays.
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this Thread Response?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(responses.getByText('Thread Response deleted')).toBeVisible();
  await expect(responses.getByText('Booked for 4pm.')).toHaveCount(0);
});

test('a company Admin’s edit reads "edited by", and deleting a Thread counts other people’s Thread Responses', async ({
  page,
  browser,
}) => {
  const title = `Heater ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'jordi.puig@example.com');
  await startThread(page, title);
  const threadUrl = page.url();

  // Laura, another member, responds.
  const laura = await signedInAs(browser, 'laura.gomez@example.com');
  await laura.goto(threadUrl);
  await sendThreadResponse(laura, laura.getByRole('region', { name: title }), 'I can let them in.');
  // She can't edit or delete Jordi's Thread: its menu holds only Copy link.
  await laura
    .getByRole('region', { name: title })
    .getByRole('button', { name: 'Thread actions' })
    .click();
  await expect(
    laura.getByRole('menu', { name: 'Thread actions' }).getByRole('menuitem'),
  ).toHaveText(['Copy link']);
  await laura.keyboard.press('Escape');

  // Marta, a company Admin, edits Laura's Thread Response.
  const marta = await signedInAs(browser, 'marta.ruiz@example.com');
  await marta.goto(threadUrl);
  const responses = marta
    .getByRole('region', { name: title })
    .getByRole('region', { name: 'Thread Responses' });
  await responses.getByRole('button', { name: 'Thread Response actions' }).click();
  await marta.getByRole('menuitem', { name: 'Edit' }).click();
  await responses.getByRole('textbox', { name: 'Edit Thread Response' }).click();
  await marta.keyboard.press('End');
  await marta.keyboard.type(' After 3pm.');
  await responses.getByRole('button', { name: 'Save' }).click();
  await expect(responses.getByText('edited by Marta Ruiz')).toBeVisible();

  // Jordi deletes his Thread: the confirmation says one of other people's goes with it.
  await page.reload();
  const panel = page.getByRole('region', { name: title });
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this Thread?' });
  await expect(
    confirm.getByText('This also deletes 1 Thread Response by other people.'),
  ).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(new RegExp(`/channels/${SEED.frontDesk}$`));
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0);

  // It's gone for Laura too.
  await laura.reload();
  await expect(laura.getByText('Thread not found')).toBeVisible();
  await Promise.all([laura.context().close(), marta.context().close()]);
});

test('the author edits a Thread’s title and description', async ({ page }) => {
  const title = `Projector ${test.info().project.name} ${Date.now()}`;
  await signIn(page, 'laura.gomez@example.com');
  const panel = await startThread(page, title);
  await panel.getByRole('button', { name: 'Thread actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Thread' });
  await dialog.getByLabel('Title').fill(`${title} (fixed)`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const edited = page.getByRole('region', { name: `${title} (fixed)` });
  await expect(edited.getByRole('heading', { name: `${title} (fixed)` })).toBeVisible();
  await expect(edited.getByText('edited', { exact: true })).toBeVisible();
});

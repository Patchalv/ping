// The local outbox both e2e servers write each email to (EMAIL_OUTBOX_DIR), so a spec can
// read a One-time password (from the second web server in playwright.config.ts, with
// SIGN_IN_CODES=on) or follow an invite or email-change link (from the main one).
import { readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const OUTBOX_DIR = join(tmpdir(), 'ping-e2e-outbox');

/** The One-time password server's port: the main one is 3100. */
export const ONE_TIME_PASSWORD_PORT = 3101;

type Mail = { to: string; subject: string; text: string };

/**
 * One email from the outbox, or undefined while the server is still writing it: the file
 * appears before its JSON is complete, and the next poll reads it whole.
 */
async function readMail(name: string): Promise<Mail | undefined> {
  try {
    return JSON.parse(await readFile(join(OUTBOX_DIR, name), 'utf8')) as Mail;
  } catch {
    return undefined;
  }
}

/**
 * Waits for a One-time password email to `email` written after `since` (ms), and returns the
 * One-time password: its first line. File names start with the time they were written.
 */
export async function oneTimePasswordFor(email: string, since: number): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const names = await readdir(OUTBOX_DIR).catch(() => [] as string[]);
    const recent = names
      .filter((name) => Number(name.split('-')[0]) >= since)
      .sort()
      .reverse();
    for (const name of recent) {
      const mail = await readMail(name);
      if (mail?.to === email && mail.subject === 'Ping one-time password') {
        const otp = mail.text.split('\n')[0];
        if (otp) return otp;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('No one-time password email arrived');
}

/**
 * Waits for an email to `email` whose link opens `path` (such as `/confirm-email`), and
 * returns that link, from the newest such email. Every spec that reads one sends to an
 * address of its own.
 */
export async function linkFor(email: string, path: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const names = (await readdir(OUTBOX_DIR).catch(() => [] as string[])).sort().reverse();
    for (const name of names) {
      const mail = await readMail(name);
      const link = mail?.to === email ? mail.text.match(/https?:\/\/\S+/g) : null;
      const found = link?.find((url) => new URL(url).pathname === path);
      if (found) return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No ${path} email arrived`);
}

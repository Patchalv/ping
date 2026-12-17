// The local outbox the One-time password server writes each email to (EMAIL_OUTBOX_DIR), so a
// spec can read a One-time password. Only the second web server in playwright.config.ts,
// with SIGN_IN_CODES=on, writes here.
import { readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const OUTBOX_DIR = join(tmpdir(), 'ping-e2e-outbox');

/** The One-time password server's port: the main one is 3100. */
export const ONE_TIME_PASSWORD_PORT = 3101;

type Mail = { to: string; subject: string; text: string };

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
      const mail = JSON.parse(await readFile(join(OUTBOX_DIR, name), 'utf8')) as Mail;
      if (mail.to === email && mail.subject === 'Ping one-time password') {
        const otp = mail.text.split('\n')[0];
        if (otp) return otp;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('No one-time password email arrived');
}

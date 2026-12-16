import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Where the e2e server writes each email it would send (LOCAL_MAIL_DIR), so a test can
 * follow an invite or email-change link. Files from earlier runs stay, which is harmless:
 * every test that reads one sends to an address of its own.
 */
export const MAIL_DIR = join(tmpdir(), 'ping-e2e-mail');

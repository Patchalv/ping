// Asking for an email change through Better Auth's change-email flow, and hearing whether
// the link went. Better Auth calls Ping's sendVerificationEmail from inside changeEmail
// but swallows (and logs) anything it throws, so the outcome travels back through
// AsyncLocalStorage, scoped to the one request.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createEmailVerificationToken } from 'better-auth/api';
import type { Database } from '../db';
import { EMAIL_CHANGE_LIFETIME_SECONDS, hashEmailChangeToken } from '../lib/email-change';
import type { Auth } from '.';
import { recordEmailChangeToken } from './queries';

/**
 * `sent`: the link went. `held`: staging kept it back. `failed`: the send failed. `taken`:
 * Better Auth found the address in use and quietly sent nothing (someone claimed it after
 * the caller's own check).
 */
export type EmailChangeSend = 'sent' | 'held' | 'failed' | 'taken';

const outcome = new AsyncLocalStorage<{ result?: EmailChangeSend }>();

/** Called by the send callback in createAuth with what happened to the link. */
export function reportEmailChangeSend(result: EmailChangeSend): void {
  const store = outcome.getStore();
  if (store) store.result = result;
}

/**
 * Makes a link that was just emailed the Staff member's only live one, for an hour: a link
 * they asked for or one an Admin did. Call it only once the email went.
 */
export async function recordEmailChangeLink(
  authDb: Database['authDb'],
  input: { staffId: string; token: string },
): Promise<void> {
  await recordEmailChangeToken(authDb, {
    staffId: input.staffId,
    tokenHash: hashEmailChangeToken(input.token),
    expiresAt: new Date(Date.now() + EMAIL_CHANGE_LIFETIME_SECONDS * 1000),
  });
}

/**
 * Runs Better Auth's change-email flow for the signed-in Staff member (from `headers`),
 * which emails a link to `newEmail`. The caller checks permission and that the address is
 * free first: Better Auth answers success for an address in use, to hide it.
 */
export async function requestEmailChange(
  auth: Auth,
  input: { headers: Headers; newEmail: string },
): Promise<EmailChangeSend> {
  const store: { result?: EmailChangeSend } = {};
  await outcome.run(store, () =>
    auth.api.changeEmail({ body: { newEmail: input.newEmail }, headers: input.headers }),
  );
  // Better Auth's one success path that skips the send is an address already in use.
  return store.result ?? 'taken';
}

/**
 * Makes the email-change token for a change an Admin asks for on a Member's behalf
 * (#147): the same signed JWT Better Auth's own change-email flow makes, bound to the
 * Member and their current address, with `requestedBy` naming the Admin. Better Auth's
 * verifyEmail ignores that claim; Ping's confirm route reads it (adminRequesterOf).
 */
export async function mintAdminEmailChangeToken(
  auth: Auth,
  input: { staffId: string; currentEmail: string; newEmail: string; requestedBy: string },
): Promise<string> {
  const { secret } = await auth.$context;
  return createEmailVerificationToken(
    secret,
    input.currentEmail,
    input.newEmail,
    EMAIL_CHANGE_LIFETIME_SECONDS,
    {
      requestType: 'change-email-verification',
      userId: input.staffId,
      requestedBy: input.requestedBy,
    },
  );
}

/**
 * The Admin who asked for an email-change token, or undefined for a change the Staff
 * member started themself. It decodes without checking the signature, so trust it only
 * once the token's hash has matched a link Ping recorded (takeEmailChangeToken): only a
 * token Ping minted can.
 */
export function adminRequesterOf(token: string): string | undefined {
  const payload = token.split('.')[1];
  if (!payload) return undefined;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof claims !== 'object' || claims === null || !('requestedBy' in claims)) {
      return undefined;
    }
    return typeof claims.requestedBy === 'string' ? claims.requestedBy : undefined;
  } catch {
    return undefined;
  }
}

// One-time passwords at sign-in (#129, ADR 0010): Better Auth's twoFactor plugin, email
// only, plus what the plugin doesn't do. Registered only when SIGN_IN_CODES=on.
//
// Facts from the plugin's source (better-auth 1.7.30), which the settings below rely on:
// - A One-time password is 6 digits. Each one allows 5 wrong guesses (`allowedAttempts`),
//   then answers TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE; a correct one is used up.
// - The sign-in challenge (the `two_factor` cookie and its verification row) lasts 10
//   minutes (`twoFactorCookieMaxAge`, 600 s by default).
// - The account lockout counts consecutive failures in the two_factor row: 10, then 15
//   minutes locked. It only works when the row exists, so every Staff member has one.
// - `totpOptions.disable` doesn't unmount the authenticator-app or backup-code routes, and
//   the plugin has no gap between sends or limit per challenge. Ping adds both.
import {
  ONE_TIME_PASSWORD_MINUTES,
  ONE_TIME_PASSWORD_SEND_GAP_SECONDS,
  ONE_TIME_PASSWORDS_PER_SIGN_IN,
} from '@ping/shared';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import type { Database } from '../db';
import type { Mailer } from '../lib/email';
import { oneTimePasswordEmail } from '../lib/one-time-password';
import { type OneTimePasswordSend, takeOneTimePasswordSend } from './queries';

/** The plugin's challenge cookie, before Better Auth adds its prefix. */
export const CHALLENGE_COOKIE = 'two_factor';

/**
 * The plugin's routes Ping never uses: the authenticator app, backup codes, and turning
 * two-factor off or on. Each is in disabledPaths, so nobody can opt out of One-time
 * passwords with their own password.
 */
export const UNUSED_TWO_FACTOR_PATHS = [
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/get-totp-uri',
  '/two-factor/verify-totp',
  '/two-factor/generate-backup-codes',
  '/two-factor/verify-backup-code',
];

/**
 * Per-IP limits on the One-time password routes, in Better Auth's database-backed limiter, so
 * a restart doesn't reset them. They only cap abuse from one address: the per-challenge
 * limits (3 sends, 5 guesses each) and the account lockout already bound each Staff member.
 * Everyone on a school's network shares one public IP, so the caps leave room for a whole
 * office signing in at 9:00: 30 Staff members with a resend each, and a few typos.
 */
export const ONE_TIME_PASSWORD_RATE_LIMITS = {
  '/two-factor/send-otp': { window: 10 * 60, max: 60 },
  '/two-factor/verify-otp': { window: 10 * 60, max: 150 },
};

export function oneTimePasswordPlugin(services: { mailer: Mailer; appUrl: string }) {
  return twoFactor({
    totpOptions: { disable: true },
    otpOptions: {
      period: ONE_TIME_PASSWORD_MINUTES,
      // Only a hash is stored: a database read never shows a usable One-time password.
      storeOTP: 'hashed',
      // A failed send is logged by the plugin, which still answers that it was sent (the
      // issue's known gap). "Send a new one-time password" is the fallback.
      sendOTP: async ({ user, otp }) => {
        await services.mailer.send(
          oneTimePasswordEmail({ to: user.email, otp, appUrl: services.appUrl }),
        );
      },
    },
  });
}

/** The 429 for a send that came too soon or one too many. */
function sendRefused(result: Exclude<OneTimePasswordSend, { allowed: true }>): APIError {
  if (result.reason === 'wait') {
    return new APIError('TOO_MANY_REQUESTS', {
      code: 'ONE_TIME_PASSWORD_WAIT',
      message: `Wait ${result.retryAfterSeconds} seconds before sending a new one-time password.`,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  return new APIError('TOO_MANY_REQUESTS', {
    code: 'ONE_TIME_PASSWORD_SEND_LIMIT',
    message: 'No more one-time passwords for this sign-in. Sign in again to get a new one.',
  });
}

/** The answer for a One-time password route reached with no sign-in challenge. */
function noChallenge(): APIError {
  return new APIError('UNAUTHORIZED', {
    code: 'INVALID_TWO_FACTOR_COOKIE',
    message: 'Invalid two factor cookie',
  });
}

/**
 * Better Auth's before hook for /two-factor/send-otp and /two-factor/verify-otp, when
 * One-time passwords are on.
 *
 * Both routes need a sign-in challenge: without one, the plugin would let a signed-in
 * session mail itself One-time passwords. A send must also come at least
 * ONE_TIME_PASSWORD_SEND_GAP_SECONDS after the last one for that challenge, and there are at
 * most ONE_TIME_PASSWORDS_PER_SIGN_IN.
 */
export function oneTimePasswordBeforeHook(database: Database) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/two-factor/send-otp' && ctx.path !== '/two-factor/verify-otp') return;
    const cookie = ctx.context.createAuthCookie(CHALLENGE_COOKIE);
    const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (!challenge) throw noChallenge();
    const found = await ctx.context.internalAdapter.findVerificationValue(challenge);
    if (!found || found.expiresAt.getTime() <= Date.now()) throw noChallenge();
    if (ctx.path !== '/two-factor/send-otp') return;
    const result = await takeOneTimePasswordSend(database.authDb, {
      challenge,
      expiresAt: found.expiresAt,
      max: ONE_TIME_PASSWORDS_PER_SIGN_IN,
      gapMs: ONE_TIME_PASSWORD_SEND_GAP_SECONDS * 1000,
      now: Date.now(),
    });
    if (!result.allowed) throw sendRefused(result);
  });
}

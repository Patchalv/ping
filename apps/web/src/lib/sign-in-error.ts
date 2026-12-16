import { ONE_TIME_PASSWORD_SEND_GAP_SECONDS } from '@ping/shared';

/** The code the server sends when a Deactivated Staff member tries to sign in. */
const DEACTIVATED_CODE = 'STAFF_MEMBER_DEACTIVATED';

/** What the sign-in form says when Better Auth refuses a sign-in. */
export function signInErrorMessage(error: { status: number; code?: string | undefined }): string {
  if (error.status === 401) return 'That email and password don’t match.';
  if (error.status === 403 && error.code === DEACTIVATED_CODE) {
    return 'You’ve been Deactivated in Ping. Ask a Ping Admin.';
  }
  if (error.status === 429) return 'Too many attempts. Wait a minute, then try again.';
  return 'Something went wrong. Try again.';
}

/** What the One-time password step does with a refusal: show it, or go back to the password. */
export type OneTimePasswordRefusal = { message: string; restart: boolean };

/** Better Auth's and Ping's codes for a refused One-time password or send. */
const ONE_TIME_PASSWORD_REFUSALS: Record<string, OneTimePasswordRefusal> = {
  INVALID_CODE: {
    message: 'That one-time password isn’t right. Check the email and try again.',
    restart: false,
  },
  OTP_HAS_EXPIRED: {
    message: 'That one-time password has expired. Send a new one.',
    restart: false,
  },
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: {
    message: 'Too many wrong tries. Send a new one-time password.',
    restart: false,
  },
  ACCOUNT_TEMPORARILY_LOCKED: {
    message: 'Too many wrong one-time passwords. Your account is locked for 15 minutes.',
    restart: false,
  },
  ONE_TIME_PASSWORD_SEND_LIMIT: {
    message: 'No more one-time passwords for this sign-in. Sign in again to get a new one.',
    restart: true,
  },
  INVALID_TWO_FACTOR_COOKIE: { message: 'Your sign-in timed out. Sign in again.', restart: true },
};

/**
 * What the One-time password step says when Better Auth refuses a One-time password or a
 * send (#129). `restart` means the sign-in challenge is gone: back to the password step.
 */
export function oneTimePasswordError(error: {
  status: number;
  code?: string | undefined;
  retryAfterSeconds?: number | undefined;
}): OneTimePasswordRefusal {
  if (error.code === 'ONE_TIME_PASSWORD_WAIT') {
    return {
      message: `Wait ${error.retryAfterSeconds ?? ONE_TIME_PASSWORD_SEND_GAP_SECONDS} seconds before sending a new one-time password.`,
      restart: false,
    };
  }
  const known = error.code ? ONE_TIME_PASSWORD_REFUSALS[error.code] : undefined;
  if (known) return known;
  if (error.status === 429) {
    return { message: 'Too many attempts. Wait a few minutes, then try again.', restart: false };
  }
  return { message: 'Something went wrong. Try again.', restart: false };
}

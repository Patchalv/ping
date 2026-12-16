import { describe, expect, it } from 'vitest';
import { oneTimePasswordError, signInErrorMessage } from './sign-in-error';

describe('signInErrorMessage', () => {
  it('says the email or password is wrong, without saying which', () => {
    expect(signInErrorMessage({ status: 401 })).toBe('That email and password don’t match.');
  });

  it('tells a Deactivated Staff member to ask an Admin', () => {
    expect(signInErrorMessage({ status: 403, code: 'STAFF_MEMBER_DEACTIVATED' })).toBe(
      'You’ve been Deactivated in Ping. Ask a Ping Admin.',
    );
  });

  it('treats another 403 as a general failure', () => {
    expect(signInErrorMessage({ status: 403 })).toBe('Something went wrong. Try again.');
  });

  it('asks the person to wait after too many attempts', () => {
    expect(signInErrorMessage({ status: 429 })).toBe(
      'Too many attempts. Wait a minute, then try again.',
    );
  });

  it('falls back to a general message', () => {
    expect(signInErrorMessage({ status: 500 })).toBe('Something went wrong. Try again.');
  });
});

describe('oneTimePasswordError', () => {
  it.each([
    ['a wrong one', 401, 'INVALID_CODE', 'That one-time password isn’t right.'],
    ['an expired one', 400, 'OTP_HAS_EXPIRED', 'has expired. Send a new one.'],
    [
      'too many guesses',
      400,
      'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
      'Send a new one-time password.',
    ],
    ['a locked account', 429, 'ACCOUNT_TEMPORARILY_LOCKED', 'locked for 15 minutes'],
  ])('explains %s and stays on the step', (_, status, code, message) => {
    const refusal = oneTimePasswordError({ status, code });
    expect(refusal.message).toContain(message);
    expect(refusal.restart).toBe(false);
  });

  it('says how long to wait before sending another', () => {
    expect(
      oneTimePasswordError({ status: 429, code: 'ONE_TIME_PASSWORD_WAIT', retryAfterSeconds: 42 }),
    ).toEqual({
      message: 'Wait 42 seconds before sending a new one-time password.',
      restart: false,
    });
  });

  it.each([
    ['an expired sign-in challenge', 401, 'INVALID_TWO_FACTOR_COOKIE'],
    ['the last send for this sign-in', 429, 'ONE_TIME_PASSWORD_SEND_LIMIT'],
  ])('goes back to the password step after %s', (_, status, code) => {
    expect(oneTimePasswordError({ status, code }).restart).toBe(true);
  });

  it('asks the person to wait when the rate limiter refuses', () => {
    expect(oneTimePasswordError({ status: 429 }).message).toBe(
      'Too many attempts. Wait a few minutes, then try again.',
    );
  });
});

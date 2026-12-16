// Sign-in and password reset: the forms' schemas. Better Auth owns the routes and checks
// the credentials and tokens; these only catch the obvious mistakes before a round trip.
import { z } from 'zod';

/** product.md › Sign-in: at least 12 characters, and not in a known breach. */
export const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;

/**
 * What the forms say about a refused password. The schema below uses the length ones;
 * the web app also shows them for the server's own refusals.
 */
export const PASSWORD_MESSAGES = {
  tooShort: `Use at least ${PASSWORD_MIN} characters.`,
  tooLong: `Keep the password to ${PASSWORD_MAX} characters or fewer.`,
  breached: 'That password has appeared in a data breach. Choose a different one.',
} as const;

const email = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .min(1, 'Enter your email address.')
  .pipe(z.email({ error: 'Enter an email address like name@example.com.' }));

/**
 * A password being set: on accepting an invite or resetting. Not trimmed: spaces can be
 * part of a password. The server also refuses a breached one.
 */
export const newPassword = z
  .string({ error: 'Choose a password.' })
  .min(PASSWORD_MIN, PASSWORD_MESSAGES.tooShort)
  .max(PASSWORD_MAX, PASSWORD_MESSAGES.tooLong);

/** The sign-in form. */
export const signInBody = z.object({
  email,
  // Not trimmed: spaces can be part of a password.
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.'),
});
export type SignInBody = z.input<typeof signInBody>;

/** The forgot-password form. Lowercased, as Better Auth matches emails. */
export const forgotPasswordBody = z.object({
  email: email.transform((value) => value.toLowerCase()),
});
export type ForgotPasswordBody = z.input<typeof forgotPasswordBody>;

/** The set-password form a reset link opens. The token comes from the link. */
export const newPasswordBody = z.object({ password: newPassword });
export type NewPasswordBody = z.input<typeof newPasswordBody>;

/** A One-time password's length: Better Auth's twoFactor plugin sends 6 digits. */
export const ONE_TIME_PASSWORD_LENGTH = 6;

/** How long a One-time password works, in minutes: the sign-in challenge's 10 minutes too. */
export const ONE_TIME_PASSWORD_MINUTES = 10;

/** At least this long between two One-time password sends for one sign-in. */
export const ONE_TIME_PASSWORD_SEND_GAP_SECONDS = 60;

/** At most this many One-time passwords for one sign-in. */
export const ONE_TIME_PASSWORDS_PER_SIGN_IN = 3;

/** What someone typed or pasted as a One-time password, without spaces: "123 456" is "123456". */
export function stripOneTimePassword(value: string): string {
  return value.replace(/\s+/g, '');
}

/**
 * The One-time password step (#129). The One-time password stays a string, so leading zeroes
 * survive. "Trust this device" is ticked by default.
 */
export const oneTimePasswordBody = z.object({
  code: z
    .string({ error: 'Enter the one-time password from your email.' })
    .transform(stripOneTimePassword)
    .pipe(
      z
        .string()
        .min(1, 'Enter the one-time password from your email.')
        .regex(
          new RegExp(`^\\d{${ONE_TIME_PASSWORD_LENGTH}}$`),
          `The one-time password is the ${ONE_TIME_PASSWORD_LENGTH} digits in your email.`,
        ),
    ),
  trustDevice: z.boolean(),
});
export type OneTimePasswordBody = z.input<typeof oneTimePasswordBody>;

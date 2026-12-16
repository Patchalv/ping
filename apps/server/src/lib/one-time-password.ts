// The One-time password email (#129). Gmail's mobile apps sometimes offer a "Copy code"
// button, with no published rule for when, so the email follows the usual advice: one
// obvious One-time password, alone at the top, and nothing else that looks like one. No
// other numbers anywhere: no IP address, device, time or reference number, which is why it
// says "ten minutes" in words. It must still work without the button.
import { escapeHtml, type MailMessage } from './email';

/** How long a One-time password works, in minutes: the plugin's 10-minute challenge too. */
export const ONE_TIME_PASSWORD_MINUTES = 10;

const LINES = [
  'Use this one-time password to sign in to Ping.',
  'It stops working ten minutes after it was sent.',
  'If you didn’t just try to sign in, someone else has your password: change your password now with “Forgot password?” on the sign-in page, and tell a Ping Admin.',
] as const;

/**
 * The email. `otp` is a string, so leading zeroes survive. `appUrl` is the host people open:
 * its origin goes in the OTP-Token header (IETF draft-goto-otp-token, not adopted yet).
 */
export function oneTimePasswordEmail(input: {
  to: string;
  otp: string;
  appUrl: string;
}): MailMessage {
  const origin = new URL(input.appUrl).origin;
  return {
    to: input.to,
    subject: 'Ping one-time password',
    text: [input.otp, ...LINES].join('\n\n'),
    html: [
      `<p style="font-size:xx-large;font-weight:bold;letter-spacing:.3em;margin:0">${escapeHtml(input.otp)}</p>`,
      ...LINES.map((line) => `<p>${escapeHtml(line)}</p>`),
    ].join('\n'),
    headers: { 'OTP-Token': `"${input.otp}"; origin="${origin}"` },
  };
}

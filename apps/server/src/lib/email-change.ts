// Changing your email (product.md › Profiles): the email that goes to the new address.
// Better Auth makes the token (a signed JWT, good for EMAIL_CHANGE_LIFETIME_SECONDS); Ping
// builds its own link, with the token in the fragment, which browsers never send to a
// server. The confirm page posts it in a body instead.
import { createHash } from 'node:crypto';
import { escapeHtml, type MailMessage } from './email';

export const EMAIL_CHANGE_LIFETIME_SECONDS = 60 * 60;

/** What Ping stores for a link: a hash, so the database never holds a usable token. */
export function hashEmailChangeToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The confirm page for an email-change token. */
function confirmLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, '')}/confirm-email#token=${token}`;
}

/** The email to the new address. `appUrl` is the host people open: staging links to staging. */
export function emailChangeEmail(input: {
  to: string;
  name: string;
  appUrl: string;
  token: string;
}): MailMessage {
  const link = confirmLink(input.appUrl, input.token);
  const footer =
    'The link works once and lasts 1 hour. Until you open it, Ping keeps using your old email. If you didn’t ask for this, you can ignore it.';
  return {
    to: input.to,
    subject: 'Confirm your new Ping email',
    text: [
      `Hi ${input.name},`,
      '',
      'You asked to use this address for Ping. Confirm it here:',
      '',
      link,
      '',
      footer,
    ].join('\n'),
    html: [
      `<p>Hi ${escapeHtml(input.name)},</p>`,
      '<p>You asked to use this address for Ping. Confirm it here:</p>',
      `<p><a href="${escapeHtml(link)}">Use this email for Ping</a></p>`,
      `<p>${escapeHtml(footer)}</p>`,
    ].join('\n'),
  };
}

/** A plain-text email and the same paragraphs as HTML, each paragraph escaped. */
function plainMessage(input: { to: string; subject: string; paragraphs: string[] }): MailMessage {
  return {
    to: input.to,
    subject: input.subject,
    text: input.paragraphs.join('\n\n'),
    html: input.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n'),
  };
}

/**
 * The email to the new address when an Admin changes a Member's email (#147). Like the
 * one above, but it says which Admin asked.
 */
export function adminEmailChangeEmail(input: {
  to: string;
  name: string;
  adminName: string;
  appUrl: string;
  token: string;
}): MailMessage {
  const link = confirmLink(input.appUrl, input.token);
  const asked = `${input.adminName}, a Ping Admin, asked to change your Ping email to this address. Confirm it here:`;
  const footer =
    'The link works once and lasts 1 hour. Until it’s opened, Ping keeps using your old email. If you didn’t expect this, tell a Ping Admin.';
  return {
    to: input.to,
    subject: 'Confirm your new Ping email',
    text: [`Hi ${input.name},`, '', asked, '', link, '', footer].join('\n'),
    html: [
      `<p>Hi ${escapeHtml(input.name)},</p>`,
      `<p>${escapeHtml(asked)}</p>`,
      `<p><a href="${escapeHtml(link)}">Use this email for Ping</a></p>`,
      `<p>${escapeHtml(footer)}</p>`,
    ].join('\n'),
  };
}

/**
 * The notice to the old address when an Admin asks to change a Member's email (#147). It
 * has no link: someone who didn't ask tells an Admin.
 */
export function emailChangeNoticeEmail(input: {
  to: string;
  name: string;
  adminName: string;
  newEmail: string;
}): MailMessage {
  return plainMessage({
    to: input.to,
    subject: 'Someone asked to change your Ping email',
    paragraphs: [
      `Hi ${input.name},`,
      `${input.adminName} asked to change your Ping email to ${input.newEmail}.`,
      'If you didn’t ask for this, tell a Ping Admin.',
    ],
  });
}

/**
 * The email to every other active Admin once an Admin's change has gone through (#147). It
 * names people only, never addresses.
 */
export function adminChangedEmailNotice(input: {
  to: string;
  adminName: string;
  staffName: string;
}): MailMessage {
  return plainMessage({
    to: input.to,
    subject: 'An Admin changed a Staff member’s Ping email',
    paragraphs: [
      `${input.adminName} changed ${input.staffName}’s Ping email.`,
      'Ping signed them out everywhere. If this wasn’t agreed, talk to the other Admins.',
    ],
  });
}

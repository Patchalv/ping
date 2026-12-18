import { describe, expect, it } from 'vitest';
import {
  adminChangedEmailNotice,
  adminEmailChangeEmail,
  EMAIL_CHANGE_LIFETIME_SECONDS,
  emailChangeEmail,
  emailChangeNoticeEmail,
} from './email-change';

describe('emailChangeEmail', () => {
  const mail = emailChangeEmail({
    to: 'rosa.new@example.com',
    name: 'Rosa <b>Ferrer</b>',
    appUrl: 'https://staging.ping.sparklanguages.com/',
    token: 'eyJ.abc-123_x.sig',
  });

  it('goes to the new address', () => {
    expect(mail.to).toBe('rosa.new@example.com');
    expect(mail.subject).toBe('Confirm your new Ping email');
  });

  it('links to the confirm page with the token in the fragment, never the path', () => {
    const link = 'https://staging.ping.sparklanguages.com/confirm-email#token=eyJ.abc-123_x.sig';
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it('escapes the person’s name in the HTML', () => {
    expect(mail.html).toContain('Rosa &lt;b&gt;Ferrer&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>Ferrer</b>');
  });

  it('says the link lasts 1 hour and works once', () => {
    expect(EMAIL_CHANGE_LIFETIME_SECONDS).toBe(3600);
    expect(mail.text).toContain('works once and lasts 1 hour');
  });
});

describe('adminEmailChangeEmail (an Admin changing a Member’s email, #147)', () => {
  const mail = adminEmailChangeEmail({
    to: 'jordi.new@example.com',
    name: 'Jordi Puig',
    adminName: 'Marta <i>Ruiz</i>',
    appUrl: 'https://staging.ping.sparklanguages.com/',
    token: 'eyJ.abc-123_x.sig',
  });

  it('goes to the new address, says which Admin asked, and links to the confirm page', () => {
    expect(mail.to).toBe('jordi.new@example.com');
    expect(mail.text).toContain(
      'Marta <i>Ruiz</i>, a Ping Admin, asked to change your Ping email to this address.',
    );
    expect(mail.html).toContain(
      'href="https://staging.ping.sparklanguages.com/confirm-email#token=eyJ.abc-123_x.sig"',
    );
    expect(mail.text).toContain('If you didn’t expect this, tell a Ping Admin.');
  });

  it('escapes the Admin’s name in the HTML', () => {
    expect(mail.html).toContain('Marta &lt;i&gt;Ruiz&lt;/i&gt;');
    expect(mail.html).not.toContain('<i>Ruiz</i>');
  });
});

describe('emailChangeNoticeEmail (the old address, #147)', () => {
  const mail = emailChangeNoticeEmail({
    to: 'jordi@example.com',
    name: 'Jordi Puig',
    adminName: 'Marta Ruiz',
    newEmail: 'jordi<script>@example.com',
  });

  it('names the Admin and the new address, tells them to tell an Admin, and has no link', () => {
    expect(mail.to).toBe('jordi@example.com');
    expect(mail.text).toContain(
      'Marta Ruiz asked to change your Ping email to jordi<script>@example.com.',
    );
    expect(mail.text).toContain('If you didn’t ask for this, tell a Ping Admin.');
    expect(mail.html).not.toContain('href=');
  });

  it('escapes the new address in the HTML', () => {
    expect(mail.html).toContain('jordi&lt;script&gt;@example.com');
    expect(mail.html).not.toContain('<script>');
  });
});

describe('adminChangedEmailNotice (the other Admins, #147)', () => {
  it('names who changed whose email', () => {
    const mail = adminChangedEmailNotice({
      to: 'laura@example.com',
      adminName: 'Marta Ruiz',
      staffName: 'Jordi & Co',
    });
    expect(mail.to).toBe('laura@example.com');
    expect(mail.text).toContain('Marta Ruiz changed Jordi & Co’s Ping email.');
    expect(mail.html).toContain('Jordi &amp; Co’s');
  });
});

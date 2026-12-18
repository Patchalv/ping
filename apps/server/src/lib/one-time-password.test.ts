import { describe, expect, it } from 'vitest';
import { oneTimePasswordEmail } from './one-time-password';

const mail = oneTimePasswordEmail({
  to: 'rosa@example.com',
  otp: '012345',
  appUrl: 'https://staging.ping.sparklanguages.com/',
});

/** The HTML as a reader sees it: tags dropped, entities decoded, one line per paragraph. */
function visibleText(html: string): string {
  return html
    .replace(/<\/p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&#39;', '’')
    .replaceAll('&amp;', '&')
    .trim();
}

describe('oneTimePasswordEmail', () => {
  it('has the subject, with no One-time password in it (subjects show on lock screens)', () => {
    expect(mail.to).toBe('rosa@example.com');
    expect(mail.subject).toBe('Ping one-time password');
  });

  it('puts the One-time password alone on the first line, leading zero kept', () => {
    expect(mail.text.split('\n')[0]).toBe('012345');
    expect(visibleText(mail.html).split('\n')[0]).toBe('012345');
  });

  it('gives the text and HTML parts the same content in the same order', () => {
    const textLines = mail.text.split('\n').filter(Boolean);
    const htmlLines = visibleText(mail.html).split('\n').filter(Boolean);
    expect(htmlLines).toEqual(textLines);
    expect(textLines).toEqual([
      '012345',
      'Use this one-time password to sign in to Ping.',
      'It stops working ten minutes after it was sent.',
      expect.stringContaining('change your password'),
    ]);
  });

  it('contains no other numbers, in either part', () => {
    const rest = (lines: string) => lines.split('\n').slice(1).join('\n');
    expect(rest(mail.text)).not.toMatch(/\d/);
    expect(rest(visibleText(mail.html))).not.toMatch(/\d/);
    expect(mail.subject).not.toMatch(/\d/);
  });

  it('shows the One-time password as large, spaced text in the HTML, never an image', () => {
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toMatch(/^<p style="[^"]*font-size:[^"]*letter-spacing:[^"]*">012345<\/p>/);
  });

  it('sends an OTP-Token header with the app’s origin', () => {
    expect(mail.headers).toEqual({
      'OTP-Token': '"012345"; origin="https://staging.ping.sparklanguages.com"',
    });
  });
});

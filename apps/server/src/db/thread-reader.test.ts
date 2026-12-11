import { describe, expect, it } from 'vitest';
import {
  formatTranscript,
  parseThreadReference,
  type ThreadTranscript,
  type TranscriptMessage,
} from './thread-reader';

const T = '3f1c2a9e-1111-4222-8333-444455556666';
const C = '9a8b7c6d-1111-4222-8333-444455556666';
const R = '0a0a0a0a-1111-4222-8333-444455556666';

describe('parseThreadReference', () => {
  it.each([
    ['a link', `https://ping.bypatrick.app/channels/${C}/threads/${T}`],
    [
      'a link with ?response',
      `https://ping.bypatrick.app/channels/${C}/threads/${T}?response=${R}`,
    ],
    ['a link with a trailing slash', `https://ping.bypatrick.app/channels/${C}/threads/${T}/`],
    ['a link with whitespace', `  https://ping.bypatrick.app/channels/${C}/threads/${T}  `],
    ['a staging link', `https://staging.ping.bypatrick.app/channels/${C}/threads/${T}`],
    ['a bare uuid', T],
  ])('returns the Thread id from %s', (_name, input) => {
    expect(parseThreadReference(input)).toBe(T);
  });

  it.each([
    'hello',
    `https://ping.bypatrick.app/channels/${C}`,
    `https://ping.bypatrick.app/channels/${C}/threads/abc`,
  ])('rejects %s', (input) => {
    expect(() => parseThreadReference(input)).toThrow(`Not a Thread link or id: ${input}`);
  });
});

const paragraph = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const message = (over: Partial<TranscriptMessage> = {}): TranscriptMessage => ({
  authorName: 'Ana',
  createdAt: new Date('2026-12-11T13:05:00Z'),
  editedAt: null,
  deleted: false,
  body: paragraph('Hello there'),
  bodyText: 'Hello there',
  attachments: [],
  ...over,
});

const transcript = (over: Partial<ThreadTranscript> = {}): ThreadTranscript => ({
  channelName: 'Ops',
  title: 'Rota',
  resolvedAt: null,
  opening: message(),
  responses: [],
  ...over,
});

describe('formatTranscript', () => {
  it('starts with the title, the header line and the opening body', () => {
    expect(formatTranscript(transcript(), 'Europe/Madrid')).toBe(
      '# Rota\n\nChannel: Ops · Started by Ana, 11 Dec 2026, 14:05 · Open\n\nHello there',
    );
  });

  it('shows when the opening Thread was edited', () => {
    const out = formatTranscript(
      transcript({ opening: message({ editedAt: new Date('2026-12-11T13:30:00Z') }) }),
      'Europe/Madrid',
    );
    expect(out.split('\n')[2]).toMatch(/· Open · edited 11 Dec 2026, 14:30$/);
  });

  it('shows when a Thread was Resolved', () => {
    const out = formatTranscript(
      transcript({ resolvedAt: new Date('2026-12-11T14:00:00Z') }),
      'Europe/Madrid',
    );
    expect(out.split('\n')[2]).toMatch(/· Resolved 11 Dec 2026, 15:00$/);
  });

  it('puts each Thread Response after a rule and a heading, marking edits', () => {
    const out = formatTranscript(
      transcript({
        responses: [
          message({ authorName: 'Ben', body: paragraph('One'), bodyText: 'One' }),
          message({
            authorName: 'Cy',
            editedAt: new Date('2026-12-11T13:30:00Z'),
            body: paragraph('Two'),
            bodyText: 'Two',
          }),
        ],
      }),
      'Europe/Madrid',
    );
    expect(out).toContain('\n\n---\n\n## Ben · 11 Dec 2026, 14:05\n\nOne');
    expect(out).toContain(
      '\n\n---\n\n## Cy · 11 Dec 2026, 14:05 (edited 11 Dec 2026, 14:30)\n\nTwo',
    );
  });

  it('shows a deleted Thread Response as a placeholder and skips its Attachments', () => {
    const out = formatTranscript(
      transcript({
        responses: [
          message({
            deleted: true,
            body: null,
            bodyText: null,
            attachments: [{ filename: 'x.png', removed: false }],
          }),
        ],
      }),
      'Europe/Madrid',
    );
    expect(out).toContain('_Thread Response deleted_');
    expect(out).not.toContain('x.png');
  });

  it('lists Attachments, marking removed ones', () => {
    const out = formatTranscript(
      transcript({
        opening: message({
          attachments: [
            { filename: 'a.png', removed: false },
            { filename: 'b.pdf', removed: true },
          ],
        }),
      }),
      'Europe/Madrid',
    );
    expect(out).toContain('Hello there\n\nAttachments: a.png, b.pdf (removed)');
  });

  it('shows a System thread as started by System', () => {
    const out = formatTranscript(transcript({ opening: message({ authorName: null }) }));
    expect(out).toContain('Started by System,');
  });

  it('falls back to bodyText when the body is not valid rich text', () => {
    const out = formatTranscript(
      transcript({ opening: message({ body: { nope: true }, bodyText: 'plain fallback' }) }),
    );
    expect(out).toMatch(/plain fallback$/);
  });
});

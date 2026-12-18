import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { createAuth } from './auth';
import type { SentrySettings } from './config';
import { createDatabase } from './db';
import { offlineAuthEmailServices, offlineInviteServices } from './test/test-app';

// Never connects: the tunnel doesn't touch the database.
const database = createDatabase('postgres://nobody@localhost:1/none');
const trustedOrigins = ['http://localhost:3000'];
const invites = offlineInviteServices();
const auth = createAuth(
  database,
  {
    secret: 'unit-test-secret-not-used-for-anything',
    baseUrl: 'http://localhost:3000',
    trustedOrigins,
    signInCodes: false,
  },
  offlineAuthEmailServices(),
);

const sentry = { dsn: 'https://abc123@o42.ingest.de.sentry.io/7', environment: 'staging' } as const;

type Forwarded = { url: string; init: RequestInit };

/** The app with a fake in place of Sentry's ingest, recording every forward. */
function tunnelApp(
  options: { sentry?: SentrySettings; upstream?: () => Promise<Response> } = { sentry },
) {
  const forwarded: Forwarded[] = [];
  const reported: unknown[] = [];
  const app = createApp({
    auth,
    database,
    trustedOrigins,
    invites,
    captureError: (error) => reported.push(error),
    ...(options.sentry ? { sentry: options.sentry } : {}),
    forwardToSentry: async (url, init) => {
      forwarded.push({ url: String(url), init });
      return options.upstream ? options.upstream() : new Response('{"id":"e1"}', { status: 200 });
    },
  });
  return { app, forwarded, reported };
}

/** An envelope as the browser SDK sends it: a JSON header line, then items. */
function envelope(header: Record<string, unknown>): string {
  return `${JSON.stringify(header)}\n{"type":"event"}\n{"message":"test error"}`;
}

/** The SDK's fetch with a string body goes out as text/plain, from Ping's own origin. */
function post(body: string, headers: Record<string, string> = {}): RequestInit {
  return {
    method: 'POST',
    body,
    headers: {
      'content-type': 'text/plain;charset=UTF-8',
      origin: trustedOrigins[0] ?? '',
      ...headers,
    },
  };
}

describe('POST /api/monitoring (the Sentry tunnel)', () => {
  it('forwards an envelope for the configured DSN to its project, unchanged, signed out', async () => {
    const { app, forwarded } = tunnelApp();
    const body = envelope({ dsn: sentry.dsn, sent_at: '2026-12-18T10:00:00.000Z' });

    const res = await app.request(
      '/api/monitoring',
      post(body, { 'fly-client-ip': '203.0.113.9' }),
    );

    expect(res.status).toBe(200);
    expect(forwarded).toHaveLength(1);
    const [only] = forwarded;
    expect(only?.url).toBe('https://o42.ingest.de.sentry.io/api/7/envelope/');
    expect(new TextDecoder().decode(only?.init.body as Uint8Array)).toBe(body);
    const headers = new Headers(only?.init.headers);
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.9');
    expect(headers.get('content-type')).toBe('application/x-sentry-envelope');
  });

  it.each([
    ['another project on the same host', 'https://abc123@o42.ingest.de.sentry.io/8'],
    ['the same project ID on another host', 'https://abc123@o99.ingest.de.sentry.io/7'],
    [
      'a host that only ends like the configured one',
      'https://abc123@evil.o42.ingest.de.sentry.io/7',
    ],
  ])('answers 400 and forwards nothing for %s', async (_case, dsn) => {
    const { app, forwarded } = tunnelApp();

    const res = await app.request('/api/monitoring', post(envelope({ dsn })));

    expect(res.status).toBe(400);
    expect(forwarded).toHaveLength(0);
  });

  it.each([
    ['no dsn in the header', envelope({ sent_at: '2026-12-18T10:00:00.000Z' })],
    ['a dsn that is not a URL', envelope({ dsn: 'not a url' })],
    ['a header that is not JSON', 'not json\n{"type":"event"}'],
    ['an empty body', ''],
  ])('answers 400 and forwards nothing for %s', async (_case, body) => {
    const { app, forwarded } = tunnelApp();

    const res = await app.request('/api/monitoring', post(body));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'validation' } });
    expect(forwarded).toHaveLength(0);
  });

  it('answers 404 when Sentry is off', async () => {
    const { app, forwarded } = tunnelApp({});

    const res = await app.request('/api/monitoring', post(envelope({ dsn: sentry.dsn })));

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(forwarded).toHaveLength(0);
  });

  it('never passes on a client-sent X-Forwarded-For, nor an IP Fly did not set', async () => {
    const { app, forwarded } = tunnelApp();

    await app.request(
      '/api/monitoring',
      post(envelope({ dsn: sentry.dsn }), { 'x-forwarded-for': '198.51.100.1' }),
    );

    expect(new Headers(forwarded[0]?.init.headers).has('x-forwarded-for')).toBe(false);
  });

  it('passes back Sentry’s status and rate-limit headers, so the SDK backs off', async () => {
    const { app } = tunnelApp({
      sentry,
      upstream: async () =>
        new Response('', {
          status: 429,
          headers: { 'x-sentry-rate-limits': '60:error:organization', 'retry-after': '60' },
        }),
    });

    const res = await app.request('/api/monitoring', post(envelope({ dsn: sentry.dsn })));

    expect(res.status).toBe(429);
    expect(res.headers.get('x-sentry-rate-limits')).toBe('60:error:organization');
    expect(res.headers.get('retry-after')).toBe('60');
  });

  it('answers 503, unreported, when Sentry can’t be reached', async () => {
    const { app, reported } = tunnelApp({
      sentry,
      upstream: () => Promise.reject(new TypeError('fetch failed')),
    });

    const res = await app.request('/api/monitoring', post(envelope({ dsn: sentry.dsn })));

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: 'unavailable' } });
    expect(reported).toEqual([]);
  });

  it('answers 413 and forwards nothing for an envelope over 1 MiB', async () => {
    const { app, forwarded } = tunnelApp();
    const header = `${JSON.stringify({ dsn: sentry.dsn })}\n`;
    const body = header + 'x'.repeat(1024 * 1024 - header.length + 1);

    const res = await app.request('/api/monitoring', post(body));

    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: { code: 'too_large', message: 'Keep the envelope to 1 MiB or less.' },
    });
    expect(forwarded).toHaveLength(0);
  });

  it('allows 120 envelopes a minute from one client IP, then answers 429', async () => {
    const { app, forwarded } = tunnelApp();
    const fromOneIp = () =>
      app.request(
        '/api/monitoring',
        post(envelope({ dsn: sentry.dsn }), { 'fly-client-ip': '203.0.113.9' }),
      );

    for (let sent = 0; sent < 120; sent += 1) expect((await fromOneIp()).status).toBe(200);
    expect((await fromOneIp()).status).toBe(429);
    expect(forwarded).toHaveLength(120);
  });

  it('matches on the project ID, so a configured DSN with a trailing slash still forwards', async () => {
    const { app, forwarded } = tunnelApp({ sentry: { ...sentry, dsn: `${sentry.dsn}/` } });

    const res = await app.request('/api/monitoring', post(envelope({ dsn: sentry.dsn })));

    expect(res.status).toBe(200);
    expect(forwarded[0]?.url).toBe('https://o42.ingest.de.sentry.io/api/7/envelope/');
  });

  it('refuses to follow a redirect, so envelopes only ever go to the DSN-built URL', async () => {
    const { app, forwarded } = tunnelApp();

    await app.request('/api/monitoring', post(envelope({ dsn: sentry.dsn })));

    // With redirect: 'error', fetch rejects a 3xx instead of re-posting elsewhere, and the
    // tunnel answers 503 (covered above).
    expect(forwarded[0]?.init.redirect).toBe('error');
  });
});

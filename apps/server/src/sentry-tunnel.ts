// The Sentry tunnel (platform.md › Monitoring): the SPA sends its error envelopes to
// POST /api/monitoring on Ping's own origin, which tracking protection and ad blockers
// leave alone, and the server forwards them to Sentry's ingest. It is not an open relay:
// it forwards only envelopes for Ping's own DSN, to a URL built from the configured DSN,
// never from the request.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { clientIp } from './auth/client-ip';
import type { SentrySettings } from './config';
import {
  NotFoundError,
  PayloadTooLargeError,
  ServiceUnavailableError,
  ValidationError,
} from './lib/errors';
import { rateLimit } from './lib/rate-limit';

/** How the tunnel reaches Sentry. Production uses fetch; tests pass a fake. */
export type ForwardToSentry = (url: string, init: RequestInit) => Promise<Response>;

/** A DSN's project ID: the last segment of its path (`https://<key>@<host>/<project ID>`). */
function projectId(dsn: URL): string | undefined {
  return dsn.pathname.split('/').filter(Boolean).pop();
}

/** Where a DSN's envelopes go: `https://<host>/api/<project ID>/envelope/`. */
function envelopeUrl(dsn: URL): string {
  return `https://${dsn.host}/api/${projectId(dsn)}/envelope/`;
}

const NEWLINE = 0x0a;

/**
 * An error envelope from the SPA is a few kilobytes; the cap stops reading well before a
 * large body could fill the server's memory. The SPA sends no attachments or replays.
 */
const MAX_ENVELOPE_BYTES = 1024 * 1024;

/**
 * Per client IP, roomy enough for a whole office behind one IP having a bad minute. The
 * SDK drops repeats of one error itself.
 */
const ENVELOPES_PER_MINUTE = 120;

/** How long the tunnel waits for Sentry before giving up on an envelope. */
const FORWARD_TIMEOUT_MS = 5000;

/** Sentry's answers the SDK reads to back off when Ping's quota runs low. */
const RATE_LIMIT_HEADERS = ['x-sentry-rate-limits', 'retry-after'];

/** The DSN in an envelope's header: its first line, a JSON object. */
function envelopeDsn(body: Uint8Array): URL {
  const end = body.indexOf(NEWLINE);
  const firstLine = new TextDecoder().decode(end === -1 ? body : body.subarray(0, end));
  let header: unknown;
  try {
    header = JSON.parse(firstLine);
  } catch {
    throw new ValidationError('Send a Sentry envelope.');
  }
  const dsn =
    typeof header === 'object' && header !== null && 'dsn' in header ? header.dsn : undefined;
  if (typeof dsn !== 'string' || !URL.canParse(dsn)) {
    throw new ValidationError('Send a Sentry envelope with its DSN.');
  }
  return new URL(dsn);
}

/** Two DSNs name the same Sentry project: the same host and project ID. */
function sameProject(a: URL, b: URL): boolean {
  const id = projectId(a);
  return id !== undefined && a.host === b.host && id === projectId(b);
}

export function sentryTunnelRoutes({
  sentry,
  forwardToSentry = fetch,
}: {
  sentry?: SentrySettings;
  forwardToSentry?: ForwardToSentry;
}) {
  // Signed out too, so errors on the sign-in page arrive. The rate limit comes first, so a
  // refused client's body is never read.
  return new Hono().post(
    '/',
    rateLimit({ name: 'sentry-tunnel', max: ENVELOPES_PER_MINUTE, windowMs: 60_000 }),
    bodyLimit({
      maxSize: MAX_ENVELOPE_BYTES,
      onError: () => {
        throw new PayloadTooLargeError('Keep the envelope to 1 MiB or less.');
      },
    }),
    async (c) => {
      // Sentry off (no SENTRY_DSN): there is nothing to forward to.
      if (!sentry) throw new NotFoundError();
      const configured = new URL(sentry.dsn);
      const body = new Uint8Array(await c.req.arrayBuffer());
      if (!sameProject(envelopeDsn(body), configured)) {
        throw new ValidationError('Send envelopes for Ping’s own Sentry project only.');
      }
      // Sentry sees the client's IP for its own filtering, as if the browser had sent the
      // envelope itself. Only the IP Fly set, never a header the client sent.
      const ip = clientIp(c.req.raw.headers);
      // Sentry down or slow is expected now and then, not a bug in Ping: a typed error, so
      // it isn't reported (to Sentry, which is the thing that's down).
      const upstream = await forwardToSentry(envelopeUrl(configured), {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/x-sentry-envelope',
          ...(ip ? { 'x-forwarded-for': ip } : {}),
        },
        // A redirect would send the envelope somewhere other than the DSN-built URL: fetch
        // rejects it instead, and the tunnel answers 503.
        redirect: 'error',
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      }).catch(() => {
        throw new ServiceUnavailableError('Sentry can’t be reached. Try again later.');
      });
      // The SDK reads only the status and the rate-limit headers, so Sentry's body (the
      // event's ID) stays behind.
      await upstream.body?.cancel();
      const headers = new Headers();
      for (const name of RATE_LIMIT_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new Response(null, { status: upstream.status, headers });
    },
  );
}

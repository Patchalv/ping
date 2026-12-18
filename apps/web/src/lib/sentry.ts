// The SPA's Sentry. The server puts the DSN, environment and release in index.html as meta
// tags at runtime, so one build serves staging and prod, and the SPA reports the server's
// release. No meta tags (local dev, tests): no Sentry.
// Envelopes go to Ping's own origin, which tracking protection and ad blockers leave alone,
// and the server forwards them to Sentry (apps/server/src/sentry-tunnel.ts).
import { SENTRY_DATA_COLLECTION, scrubSentryBreadcrumb, scrubSentryEvent } from '@ping/shared';
import * as Sentry from '@sentry/browser';
import { meta } from './meta';

export function initSentry(): void {
  const dsn = meta('sentry-dsn');
  const environment = meta('sentry-environment');
  if (!dsn || !environment) return;
  Sentry.init({
    dsn,
    environment,
    release: meta('sentry-release'),
    tunnel: '/api/monitoring',
    dataCollection: SENTRY_DATA_COLLECTION,
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: scrubSentryBreadcrumb,
  });
}

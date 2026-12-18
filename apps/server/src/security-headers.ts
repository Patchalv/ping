// Baseline security headers (platform.md › Baseline security): Hono's secureHeaders with a
// strict same-origin CSP. Scripts reach only Ping: the SPA reports to Sentry through the
// tunnel at POST /api/monitoring (sentry-tunnel.ts). Images may also come from object
// storage (an Attachment opens through a redirect to a signed link) and from blob: URLs
// (the composer's previews of files still being attached).
import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';

export function securityHeaders({ storageOrigin }: { storageOrigin: string | undefined }) {
  const self = "'self'";
  const imgSrc = [self, 'data:', 'blob:', ...(storageOrigin ? [storageOrigin] : [])];
  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: [self],
      scriptSrc: [self],
      styleSrc: [self],
      imgSrc,
      fontSrc: [self],
      connectSrc: [self],
      objectSrc: ["'none'"],
      baseUri: [self],
      formAction: [self],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
  });
}

/**
 * `Cache-Control: no-store` on every /api response, errors included: no browser or proxy
 * keeps a copy of a Staff member's data, such as a Private channel's.
 */
export const noStoreOnApi = createMiddleware(async (c, next) => {
  await next();
  if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
});

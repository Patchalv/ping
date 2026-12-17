import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

// Better Auth's own client, for its routes under /api/auth (sign-in, sign-out, the
// session). The one exception to "the typed hc client only": Better Auth's routes are
// not part of the Hono RPC AppType. Everything else goes through lib/api.ts.
// twoFactorClient adds the One-time password step's routes (#129). Ping shows the step
// itself when sign-in answers twoFactorRedirect, so it sets no redirect page.
export const authClient = createAuthClient({ basePath: '/api/auth', plugins: [twoFactorClient()] });

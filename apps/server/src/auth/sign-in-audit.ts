// Ping's own Better Auth plugin: the sign-in audit and forgetting trusted devices. It is a
// plugin, not the `hooks.after` option, because Better Auth runs that option before every
// plugin's after hooks. Listed after twoFactor, it sees the plugin's answer: a correct
// password that still needs a One-time password has no session and isn't an error.
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';
import type { Database } from '../db';
import type { SignInFailureReason } from '../db/schema';
import { clientIp } from './client-ip';
import { CHALLENGE_COOKIE } from './one-time-password';
import { deleteTrustedDevices, findUserIdByEmail, insertAuditEvent } from './queries';

const AUDITED_PATHS = new Set(['/sign-in/email', '/two-factor/verify-otp']);
const PASSWORD_PATHS = new Set(['/change-password', '/reset-password']);

/** Whose reset a /reset-password request is, read by the before hook while the token exists. */
const resetStaffIds = new WeakMap<object, string>();

export function signInAuditPlugin(options: {
  database: Database;
  /** Whether One-time passwords are on: a session from the password alone is then a trusted device. */
  signInCodes: boolean;
}) {
  const { database } = options;

  async function recordSuccess(staffId: string, ip: string | null, trustedDevice: boolean) {
    await database.withStaffTx(staffId, (tx) =>
      insertAuditEvent(tx, {
        actorId: staffId,
        kind: 'sign_in_succeeded',
        targetStaffId: staffId,
        ipAddress: ip,
        trustedDevice: trustedDevice ? true : null,
      }),
    );
  }

  async function recordFailure(
    staffId: string | undefined,
    ip: string | null,
    reason: SignInFailureReason,
  ) {
    await database.withAnonymousTx((tx) =>
      insertAuditEvent(tx, {
        kind: 'sign_in_failed',
        targetStaffId: staffId ?? null,
        ipAddress: ip,
        reason,
      }),
    );
  }

  return {
    id: 'ping-sign-in-audit',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/reset-password',
          handler: createAuthMiddleware(async (ctx) => {
            const token: unknown = ctx.body?.token ?? ctx.query?.token;
            if (typeof token !== 'string') return;
            const found = await ctx.context.internalAdapter.findVerificationValue(
              `reset-password:${token}`,
            );
            if (found) resetStaffIds.set(ctx.context, found.value);
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => AUDITED_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const ip = clientIp(ctx.request?.headers ?? ctx.headers);
            const newSession = ctx.context.newSession;
            const failed = isAPIError(ctx.context.returned);

            // An audit insert that fails makes the sign-in fail loudly too, even though the
            // session row exists: a sign-in with no audit record is worse than a retry.
            if (newSession && !failed) {
              // A session straight from the password means a trusted device, when One-time
              // passwords are on.
              const trusted = ctx.path === '/sign-in/email' && options.signInCodes;
              await recordSuccess(newSession.user.id, ip, trusted);
              return;
            }

            if (ctx.path === '/two-factor/verify-otp') {
              // The challenge is still there after a wrong One-time password.
              const cookie = ctx.context.createAuthCookie(CHALLENGE_COOKIE);
              const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
              const found = challenge
                ? await ctx.context.internalAdapter.findVerificationValue(challenge)
                : null;
              await recordFailure(found?.value, ip, 'code');
              return;
            }

            // The right password, with a One-time password still to come: nothing yet.
            if (!failed) return;

            // Failed: record the matched Staff member's ID when there is one. Never the email.
            const email = typeof ctx.body?.email === 'string' ? ctx.body.email : '';
            const matchedId = email ? await findUserIdByEmail(database.authDb, email) : undefined;
            await recordFailure(matchedId, ip, 'password');
          }),
        },
        {
          // A new password forgets every trusted device: the next sign-in asks for a
          // One-time password. Better Auth keeps the trust cookie after a reset, so Ping
          // deletes the rows behind it.
          matcher: (ctx) => PASSWORD_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            if (isAPIError(ctx.context.returned)) return;
            const staffId =
              ctx.path === '/reset-password'
                ? resetStaffIds.get(ctx.context)
                : ctx.context.session?.user.id;
            if (staffId) await deleteTrustedDevices(database.authDb, staffId);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

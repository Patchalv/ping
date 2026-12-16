// Better Auth: email and password only, public sign-up off, no admin plugin (ADR 0004).
// Better Auth reaches its own tables through the database's auth handle. Everything
// that touches Ping's tables goes through withStaffTx() or withAnonymousTx().
import { PASSWORD_MESSAGES, redactSensitiveText } from '@ping/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api';
import { haveIBeenPwned } from 'better-auth/plugins';
import type { ServerConfig } from '../config';
import { type Database, schema } from '../db';
import type { Mailer } from '../lib/email';
import {
  EMAIL_CHANGE_LIFETIME_SECONDS,
  emailChangeEmail,
  hashEmailChangeToken,
} from '../lib/email-change';
import { perEmailLimit, RESET_LIFETIME_SECONDS, resetEmail } from '../lib/password-reset';
import { CLIENT_IP_HEADERS, clientIp } from './client-ip';
import { reportEmailChangeSend } from './email-change';
import {
  findStaffForSignIn,
  findUserIdByEmail,
  insertAuditEvent,
  isActiveStaff,
  recordEmailChangeToken,
} from './queries';

const SEVEN_DAYS = 60 * 60 * 24 * 7;

const DEACTIVATED_CODE = 'STAFF_MEMBER_DEACTIVATED';

/** What password reset and changing your email need beyond the database. */
export type AuthEmailServices = {
  mailer: Mailer;
  /** The URL people open, for reset and email-change links. Staging links to staging. */
  appUrl: string;
  /** The breached-password check (Have I Been Pwned). Tests pass a fake. */
  isPasswordCompromised(password: string): Promise<boolean>;
  /** Sentry, for a reset or email-change email that couldn't be sent. */
  reportError(error: unknown): void;
};

/** Better Auth's answer to a dead reset link, used too for one Ping refuses. */
function invalidToken() {
  return new APIError('BAD_REQUEST', { code: 'INVALID_TOKEN', message: 'Invalid token' });
}

export function createAuth(
  database: Database,
  config: ServerConfig['auth'],
  services: AuthEmailServices,
) {
  // product.md › Password reset: 3 links per email per hour, on top of Better Auth's
  // per-IP limiter (3 a minute on /request-password-reset).
  const resetLimit = perEmailLimit({ max: 3, windowMs: RESET_LIFETIME_SECONDS * 1000 });

  /**
   * Emails a reset link, called by Better Auth only for an email it found. Sends nothing
   * to an Invited or Deactivated person, or past the per-email limit. A failed send is
   * reported, never thrown: the person always gets the same answer.
   */
  async function sendResetLink(user: { id: string; email: string; name: string }, token: string) {
    try {
      const active = await database.withStaffTx(user.id, (tx) => isActiveStaff(tx, user.id));
      if (!active || !resetLimit.take(user.email)) return;
      // `held` (staging, not on the allowlist) is working as configured: not reported.
      await services.mailer.send(
        resetEmail({ to: user.email, name: user.name, appUrl: services.appUrl, token }),
      );
    } catch (error) {
      services.reportError(error);
      console.error(
        `Password reset email not sent (${error instanceof Error ? error.name : 'unknown error'})`,
      );
    }
  }

  /**
   * Emails an email-change link to the new address, called by Better Auth's change-email
   * flow with the new address as `user.email`, then records the token's hash as the only
   * live link for that Staff member. Reports the outcome to requestEmailChange (see
   * auth/email-change.ts); a failed send is reported to Sentry and records nothing.
   */
  async function sendEmailChangeLink(
    user: { id: string; email: string; name: string },
    token: string,
  ) {
    try {
      const result = await services.mailer.send(
        emailChangeEmail({ to: user.email, name: user.name, appUrl: services.appUrl, token }),
      );
      // `held` (staging, not on the allowlist) is working as configured: not reported.
      if (result === 'held') return reportEmailChangeSend('held');
      await recordEmailChangeToken(database.authDb, {
        staffId: user.id,
        tokenHash: hashEmailChangeToken(token),
        expiresAt: new Date(Date.now() + EMAIL_CHANGE_LIFETIME_SECONDS * 1000),
      });
      reportEmailChangeSend('sent');
    } catch (error) {
      services.reportError(error);
      reportEmailChangeSend('failed');
    }
  }

  return betterAuth({
    appName: 'Ping',
    baseURL: config.baseUrl,
    basePath: '/api/auth',
    secret: config.secret,
    trustedOrigins: config.trustedOrigins,
    database: drizzleAdapter(database.authDb, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        rateLimit: schema.rateLimit,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      // Better Auth's token, in its verification table: one use, 1 hour. Ping sends its own
      // link (see lib/password-reset.ts), never Better Auth's `url`.
      resetPasswordTokenExpiresIn: RESET_LIFETIME_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) => sendResetLink(user, token),
    },
    // Changing your email (product.md › Profiles): Better Auth's change-email flow, with
    // the link going straight to the new address (no confirmation from the old one, and
    // never a change without the link). Ping's routes in features/staff are the only way
    // in: they refuse an address in use (Better Auth answers 200 for one, to hide it), and
    // record the audit events.
    user: { changeEmail: { enabled: true, updateEmailWithoutVerification: false } },
    emailVerification: {
      sendOnSignUp: false,
      expiresIn: EMAIL_CHANGE_LIFETIME_SECONDS,
      sendVerificationEmail: ({ user, token }) => sendEmailChangeLink(user, token),
    },
    // Reached only through Ping's routes, which call auth.api directly (disabledPaths
    // applies to HTTP only). /update-user would skip Ping's name rules, and
    // /send-verification-email is a public route that setting sendVerificationEmail opens.
    disabledPaths: ['/update-user', '/change-email', '/verify-email', '/send-verification-email'],
    session: { expiresIn: SEVEN_DAYS },
    // Better Auth turns it off outside production by default; Ping wants it everywhere. The
    // counts live in the rate_limit table, so a deploy or restart doesn't reset them (#129).
    rateLimit: { enabled: true, storage: 'database' },
    advanced: {
      database: { generateId: 'uuid' },
      useSecureCookies: true,
      defaultCookieAttributes: { sameSite: 'lax', secure: true, httpOnly: true },
      ipAddress: { ipAddressHeaders: CLIENT_IP_HEADERS },
    },
    telemetry: { enabled: false },
    // Better Auth's own log lines, minus their extra arguments (which can hold request
    // data) and with email addresses removed: logs never contain them.
    logger: {
      log: (level, message) => {
        console[level](`[better-auth] ${redactSensitiveText(message)}`);
      },
    },
    // The breached-password check runs on password change. Sign-in never calls it. Reset
    // runs Ping's own check in the before hook, as invite accept does, so tests can fake it.
    plugins: [haveIBeenPwned({ paths: ['/change-password'] })],
    databaseHooks: {
      session: {
        create: {
          // Refuses sign-in to Deactivated Staff members, and to a user with no
          // staff_member row. Runs after the password has been checked, as that Staff
          // member, so the read goes through the staff_member policy.
          before: async (session) => {
            const staff = await database.withStaffTx(session.userId, (tx) =>
              findStaffForSignIn(tx, session.userId),
            );
            if (!staff || staff.deactivatedAt) {
              throw new APIError('FORBIDDEN', {
                code: DEACTIVATED_CODE,
                message: 'You’ve been Deactivated in Ping. Ask a Ping Admin.',
              });
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/reset-password') return;
        const token: unknown = ctx.body?.token ?? ctx.query?.token;
        const newPassword: unknown = ctx.body?.newPassword;
        if (typeof token !== 'string' || typeof newPassword !== 'string') return;
        // Only an active Staff member's link sets a password. Better Auth would otherwise
        // create one for an Invited person, who joins through their invite instead.
        const found = await ctx.context.internalAdapter.findVerificationValue(
          `reset-password:${token}`,
        );
        if (!found || found.expiresAt < new Date()) throw invalidToken();
        const active = await database.withStaffTx(found.value, (tx) =>
          isActiveStaff(tx, found.value),
        );
        if (!active) throw invalidToken();
        // When the breach check can't run, refuse rather than accept an unchecked password.
        const compromised = await services.isPasswordCompromised(newPassword).catch(() => {
          throw new APIError('SERVICE_UNAVAILABLE', {
            message: 'We couldn’t check your password just now. Try again in a minute.',
          });
        });
        if (compromised) {
          throw new APIError('BAD_REQUEST', {
            code: 'PASSWORD_COMPROMISED',
            message: PASSWORD_MESSAGES.breached,
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-in/email') return;
        const ip = clientIp(ctx.request?.headers ?? ctx.headers);
        const newSession = ctx.context.newSession;

        // An audit insert that fails makes the sign-in fail loudly too, even though the
        // session row exists: a sign-in with no audit record is worse than a retry.
        if (newSession && !isAPIError(ctx.context.returned)) {
          const staffId = newSession.user.id;
          await database.withStaffTx(staffId, (tx) =>
            insertAuditEvent(tx, {
              actorId: staffId,
              kind: 'sign_in_succeeded',
              targetStaffId: staffId,
              ipAddress: ip,
            }),
          );
          return;
        }

        // Failed: record the matched Staff member's ID when there is one. Never the email.
        const email = typeof ctx.body?.email === 'string' ? ctx.body.email : '';
        const matchedId = email ? await findUserIdByEmail(database.authDb, email) : undefined;
        await database.withAnonymousTx((tx) =>
          insertAuditEvent(tx, {
            kind: 'sign_in_failed',
            targetStaffId: matchedId ?? null,
            ipAddress: ip,
          }),
        );
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

// Confirming an email change (product.md › Profiles), mounted at /api/email-change. The
// link may be opened signed out, or on another device, so this route has no signedIn or
// withActorTx: the token says whose change it is. It sits on the route-coverage allowlist
// with its own tests (profile-routes.int.test.ts). The token travels in the body, never
// the URL, so it can't reach a log. Rate limited per client IP.
//
// Better Auth makes and checks the token (a signed JWT bound to the old address) and
// changes the email. Ping adds what the JWT alone can't: the link works once, a newer link
// replaces an older one, a Deactivated person's link does nothing, and an address taken
// since the link was sent is refused.
//
// A link an Admin asked for (#147) carries the Admin's ID. It works only while that Admin
// is still an active Admin and the Staff member still an active Member; once it's used,
// the Staff member is signed out everywhere and every other active Admin is told.
import { type EmailChangeConfirmed, emailChangeTokenBody } from '@ping/shared';
import { isAPIError } from 'better-auth/api';
import { type Context, Hono } from 'hono';
import type { Auth } from '../../auth';
import { adminRequesterOf } from '../../auth/email-change';
import {
  deleteSessions,
  deleteTrustedDevices,
  findActiveStaff,
  insertAuditEvent,
  isActiveStaff,
  listOtherActiveAdmins,
  takeEmailChangeToken,
} from '../../auth/queries';
import type { Database, Tx } from '../../db';
import type { Mailer } from '../../lib/email';
import { adminChangedEmailNotice, hashEmailChangeToken } from '../../lib/email-change';
import { ConflictError, NotFoundError } from '../../lib/errors';
import { rateLimit } from '../../lib/rate-limit';
import { publish } from '../../lib/sse/publish';
import { isUniqueViolation } from '../../lib/unique-violation';
import { validate } from '../../lib/validate';
import { canUseAdminEmailChangeLink } from '../../permissions/staff';

/** How to get a new link: from your profile, or from an Admin when they sent it. */
const howToGetANewLink = (byAdmin: boolean) =>
  byAdmin
    ? 'Ask a Ping Admin to send a new one.'
    : 'Change your email again from your profile to get a new one.';
const deadLink = (byAdmin: boolean) =>
  new NotFoundError(`This link doesn’t work any more. ${howToGetANewLink(byAdmin)}`);
const expiredLink = (byAdmin: boolean) =>
  new ConflictError(`This link has expired. ${howToGetANewLink(byAdmin)}`);

/** The Admin who asked for a change and the Staff member it's for, when each is active. */
async function findAdminAndMember(tx: Tx, input: { adminId: string; staffId: string }) {
  return {
    admin: await findActiveStaff(tx, input.adminId),
    member: await findActiveStaff(tx, input.staffId),
  };
}

export function emailChangeRoutes(options: {
  auth: Auth;
  database: Database;
  mailer: Mailer;
  /** Reports an error the route recovered from (Sentry, in production). */
  reportError(error: unknown, c: Context): void;
}) {
  const { auth, database, mailer } = options;
  const confirmLimit = rateLimit({
    name: 'email-change-confirm',
    max: 20,
    windowMs: 10 * 60 * 1000,
  });

  /**
   * After an Admin's change has gone through: the Staff member is signed out everywhere,
   * every device they trusted is forgotten (so their next sign-in asks for a One-time
   * password), and it's recorded in the Admin's name, in one transaction; then, after it commits,
   * every other active Admin is emailed. A failed email is reported, never thrown: the
   * change is done.
   */
  async function finishAdminEmailChange(c: Context, input: { adminId: string; staffId: string }) {
    const { adminId, staffId } = input;
    const { names, admins } = await database.withStaffTx(adminId, async (tx) => {
      await deleteSessions(tx, staffId);
      await deleteTrustedDevices(tx, staffId);
      await insertAuditEvent(tx, {
        actorId: adminId,
        kind: 'admin_changed_email',
        targetStaffId: staffId,
      });
      const { admin, member } = await findAdminAndMember(tx, { adminId, staffId });
      return {
        names: { adminName: admin?.name ?? 'A Ping Admin', staffName: member?.name ?? 'Someone' },
        admins: await listOtherActiveAdmins(tx, adminId),
      };
    });
    await Promise.all(
      admins.map((other) =>
        mailer
          .send(adminChangedEmailNotice({ to: other.email, ...names }))
          .catch((error: unknown) => options.reportError(error, c)),
      ),
    );
  }

  return new Hono().post(
    '/confirm',
    confirmLimit,
    validate('json', emailChangeTokenBody),
    async (c) => {
      const { token } = c.req.valid('json');
      // Trusted only once the hash below has matched; before that, it picks the wording.
      const requestedBy = adminRequesterOf(token);
      const byAdmin = requestedBy !== undefined;
      // Used up whatever happens next: a link that fails here never works later either.
      const link = await takeEmailChangeToken(database.authDb, hashEmailChangeToken(token));
      if (!link) throw deadLink(byAdmin);
      if (link.expiresAt <= new Date()) throw expiredLink(byAdmin);
      const { staffId } = link;
      const allowed = requestedBy
        ? await database.withStaffTx(
            requestedBy,
            async (tx) =>
              canUseAdminEmailChangeLink(
                await findAdminAndMember(tx, { adminId: requestedBy, staffId }),
              ).allow,
          )
        : await database.withStaffTx(staffId, (tx) => isActiveStaff(tx, staffId));
      if (!allowed) throw deadLink(byAdmin);

      let email: string;
      try {
        // Better Auth refuses a token for someone else when another person is signed in on
        // this browser, so the cookie goes along.
        const result = await auth.api.verifyEmail({ query: { token }, headers: c.req.raw.headers });
        // A change answers with the updated user; anything else changed no email.
        if (!result || !('user' in result) || !result.user) throw deadLink(byAdmin);
        // Better Auth types the parsed user as `{}`; it's the user row, email included.
        email = (result.user as { email: string }).email;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError(
            'Someone in Ping started using that email after your link was sent. Choose another.',
          );
        }
        if (isAPIError(error)) {
          throw error.body?.code === 'TOKEN_EXPIRED' ? expiredLink(byAdmin) : deadLink(byAdmin);
        }
        throw error;
      }

      if (requestedBy) {
        await finishAdminEmailChange(c, { adminId: requestedBy, staffId });
      } else {
        await database.withStaffTx(staffId, (tx) =>
          insertAuditEvent(tx, { actorId: staffId, kind: 'email_changed', targetStaffId: staffId }),
        );
      }
      publish({ kind: 'staff.changed', staffId });
      return c.json({ email } satisfies EmailChangeConfirmed);
    },
  );
}

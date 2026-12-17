// The auth module's queries. Each takes a transaction from withStaffTx or
// withAnonymousTx, except the user lookup, which reads Better Auth's own table.
import { and, eq, isNotNull, isNull, like, ne, sql } from 'drizzle-orm';
import { type Database, schema, type Tx } from '../db';
import type { Actor } from '../permissions/actor';

const { auditEvent, session, staffMember, user, verification } = schema;

/**
 * The acting Staff member's role, read through the staff_member policy, which shows a
 * Deactivated (or unknown) Staff member nothing. Undefined means they act for nobody.
 */
export async function findActiveStaffRole(
  tx: Tx,
  staffId: string,
): Promise<Actor['role'] | undefined> {
  const rows = await tx
    .select({ role: staffMember.role })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  return rows[0]?.role;
}

/** The staff_member row behind a sign-in, or undefined when there is none. */
export async function findStaffForSignIn(
  tx: Tx,
  staffId: string,
): Promise<{ deactivatedAt: Date | null } | undefined> {
  const rows = await tx
    .select({ deactivatedAt: staffMember.deactivatedAt })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  return rows[0];
}

/**
 * Whether the Staff member has joined and isn't Deactivated: only they can reset a
 * password. A row the policy hides counts as not active.
 */
export async function isActiveStaff(tx: Tx, staffId: string): Promise<boolean> {
  const rows = await tx
    .select({ joinedAt: staffMember.joinedAt, deactivatedAt: staffMember.deactivatedAt })
    .from(staffMember)
    .where(eq(staffMember.id, staffId));
  const row = rows[0];
  return Boolean(row?.joinedAt && !row.deactivatedAt);
}

/**
 * An active Staff member's role and name, or undefined when they haven't joined, are
 * Deactivated, or the policy hides them.
 */
export async function findActiveStaff(
  tx: Tx,
  staffId: string,
): Promise<{ role: Actor['role']; name: string } | undefined> {
  const rows = await tx
    .select({ role: staffMember.role, name: user.name })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .where(
      and(
        eq(staffMember.id, staffId),
        isNotNull(staffMember.joinedAt),
        isNull(staffMember.deactivatedAt),
      ),
    );
  return rows[0];
}

/** Every active Admin but one, with the address to tell them at. */
export async function listOtherActiveAdmins(
  tx: Tx,
  exceptStaffId: string,
): Promise<{ email: string }[]> {
  return tx
    .select({ email: user.email })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .where(
      and(
        eq(staffMember.role, 'admin'),
        isNotNull(staffMember.joinedAt),
        isNull(staffMember.deactivatedAt),
        ne(staffMember.id, exceptStaffId),
      ),
    );
}

/** Signs a Staff member out everywhere. */
export async function deleteSessions(tx: Tx, staffId: string): Promise<void> {
  await tx.delete(session).where(eq(session.userId, staffId));
}

export async function insertAuditEvent(
  tx: Tx,
  event: typeof auditEvent.$inferInsert,
): Promise<void> {
  await tx.insert(auditEvent).values(event);
}

/** The verification row identifier for an email-change token: its hash, never the token. */
const emailChangeIdentifier = (tokenHash: string) => `email-change:${tokenHash}`;

/**
 * Records a new email-change link as the only live one for that Staff member. Better
 * Auth's token is a stateless JWT; this row is what makes the link work once, and makes
 * an older link stop working when a newer one is sent.
 */
export async function recordEmailChangeToken(
  authDb: Database['authDb'],
  input: { staffId: string; tokenHash: string; expiresAt: Date },
): Promise<void> {
  await authDb.transaction(async (tx) => {
    await tx
      .delete(verification)
      .where(
        and(like(verification.identifier, 'email-change:%'), eq(verification.value, input.staffId)),
      );
    await tx.insert(verification).values({
      identifier: emailChangeIdentifier(input.tokenHash),
      value: input.staffId,
      expiresAt: input.expiresAt,
    });
  });
}

/** The Staff member a waiting email-change link is for, without using it up. */
export async function findEmailChangeToken(
  authDb: Database['authDb'],
  tokenHash: string,
): Promise<{ staffId: string } | undefined> {
  const rows = await authDb
    .select({ staffId: verification.value })
    .from(verification)
    .where(eq(verification.identifier, emailChangeIdentifier(tokenHash)));
  return rows[0];
}

/**
 * Uses up an email-change link: deletes its row and returns whose it was and when it
 * expires. Undefined for a link that's unknown, already used, or replaced by a newer one.
 * The delete is atomic, so two tabs opening the same link can't both use it.
 */
export async function takeEmailChangeToken(
  authDb: Database['authDb'],
  tokenHash: string,
): Promise<{ staffId: string; expiresAt: Date } | undefined> {
  const rows = await authDb
    .delete(verification)
    .where(eq(verification.identifier, emailChangeIdentifier(tokenHash)))
    .returning({ staffId: verification.value, expiresAt: verification.expiresAt });
  return rows[0];
}

/** The user an email belongs to, matched case-insensitively. Never logged. */
export async function findUserIdByEmail(
  authDb: Database['authDb'],
  email: string,
): Promise<string | undefined> {
  const rows = await authDb
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = lower(${email})`);
  return rows[0]?.id;
}

/**
 * Forgets every device the Staff member trusted, so their next sign-in asks for a One-time
 * password. Better Auth keeps each trusted device as a verification row, `trust-device-…`,
 * whose value is the user's ID; the browser's cookie stops working once its row is gone.
 */
export async function deleteTrustedDevices(
  authDb: Database['authDb'] | Tx,
  staffId: string,
): Promise<void> {
  await authDb
    .delete(verification)
    .where(and(like(verification.identifier, 'trust-device-%'), eq(verification.value, staffId)));
}

/** What a request for another One-time password gets: sent, wait, or out of sends. */
export type OneTimePasswordSend =
  | { allowed: true }
  | { allowed: false; reason: 'wait'; retryAfterSeconds: number }
  | { allowed: false; reason: 'limit' };

/**
 * Counts a One-time password send against its sign-in challenge: at most `max` sends, at
 * least `gapMs` apart. The count is a verification row, `2fa-sends-<challenge>`, valued
 * `<count>:<last send in ms>` and expiring with the challenge, so a restart keeps it. A
 * transaction-scoped advisory lock makes concurrent sends for one challenge queue.
 */
export async function takeOneTimePasswordSend(
  authDb: Database['authDb'],
  input: { challenge: string; expiresAt: Date; max: number; gapMs: number; now: number },
): Promise<OneTimePasswordSend> {
  const identifier = `2fa-sends-${input.challenge}`;
  return authDb.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${identifier}))`);
    const rows = await tx
      .select({ id: verification.id, value: verification.value })
      .from(verification)
      .where(eq(verification.identifier, identifier));
    const row = rows[0];
    const [count = 0, last = 0] = (row?.value ?? '0:0').split(':').map(Number);
    if (count >= input.max) return { allowed: false, reason: 'limit' };
    const wait = last + input.gapMs - input.now;
    if (count > 0 && wait > 0) {
      return { allowed: false, reason: 'wait', retryAfterSeconds: Math.ceil(wait / 1000) };
    }
    const value = `${count + 1}:${input.now}`;
    if (row) {
      await tx.update(verification).set({ value }).where(eq(verification.id, row.id));
    } else {
      await tx.insert(verification).values({ identifier, value, expiresAt: input.expiresAt });
    }
    return { allowed: true };
  });
}

/** Why `pnpm staff:change-email` refused. */
export type ChangeEmailRefusal = 'unknown-email' | 'email-in-use';

/**
 * Recovery for a Staff member who lost their inbox (#129): moves them to a new address,
 * signs them out everywhere, forgets their trusted devices and any pending email-change
 * link, and records `email_changed` with no actor (a system action), all in one
 * transaction. Refuses an address any Staff member uses, Active, Invited or Deactivated:
 * every one has a user row.
 */
export async function changeStaffEmail(
  authDb: Database['authDb'],
  input: { currentEmail: string; newEmail: string },
): Promise<{ changed: true; staffId: string } | { changed: false; reason: ChangeEmailRefusal }> {
  return authDb.transaction(async (tx) => {
    const found = await tx
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = lower(${input.currentEmail})`)
      .for('update');
    const staffId = found[0]?.id;
    if (!staffId) return { changed: false, reason: 'unknown-email' };
    const taken = await tx
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = lower(${input.newEmail})`);
    if (taken.length > 0) return { changed: false, reason: 'email-in-use' };
    await tx.update(user).set({ email: input.newEmail }).where(eq(user.id, staffId));
    await tx.delete(session).where(eq(session.userId, staffId));
    await deleteTrustedDevices(tx, staffId);
    await tx
      .delete(verification)
      .where(and(like(verification.identifier, 'email-change:%'), eq(verification.value, staffId)));
    await tx.insert(auditEvent).values({ kind: 'email_changed', targetStaffId: staffId });
    return { changed: true, staffId };
  });
}

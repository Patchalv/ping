// An Admin changing a Member's email (#147), beyond the permission matrix. The Admin's
// route (POST /api/staff/:staffId/admin-email) sends a link to the new address and a
// notice to the old one; the link opens the same confirm route as a change you start
// yourself (POST /api/email-change/confirm), which then signs the Member out everywhere and
// tells the other Admins.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createStaffMember, type StaffFixture } from '../../db/test-support';
import { liveHub } from '../../lib/sse/publish';
import {
  createTestApp,
  emailChangeTokenFor,
  jsonHeaders,
  signIn,
  type TestApp,
} from '../../test/test-app';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp();
});
afterAll(async () => {
  await testApp.close();
});

const freshEmail = () => `new-${randomUUID()}@example.test`;

/** A signed-in Staff member and their Cookie header. */
async function signedIn(options: { role?: 'admin' | 'member'; name?: string } = {}) {
  const staff = await createStaffMember(options);
  return { staff, cookie: await signIn(testApp, staff) };
}

function send(path: string, init: { cookie?: string; body?: unknown }) {
  return testApp.app.request(path, {
    method: 'POST',
    headers: jsonHeaders(init.cookie ? { cookie: init.cookie } : {}),
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

function adminChangesEmail(cookie: string, target: StaffFixture, email: string) {
  return send(`/api/staff/${target.id}/admin-email`, { cookie, body: { email } });
}

async function emailOf(staffId: string) {
  return asOwner(async (query) => {
    const result = await query<{ email: string }>('select email from "user" where id = $1', [
      staffId,
    ]);
    return result.rows[0]?.email;
  });
}

async function auditRows(staffId: string) {
  return asOwner(async (query) => {
    const result = await query<{ kind: string; actor_id: string | null }>(
      `select kind, actor_id from audit_event
        where target_staff_id = $1 and kind like '%email%' order by created_at`,
      [staffId],
    );
    return result.rows;
  });
}

function confirm(token: string, cookie?: string) {
  return send('/api/email-change/confirm', { body: { token }, ...(cookie ? { cookie } : {}) });
}

async function sessionCount(staffId: string) {
  return asOwner(async (query) => {
    const result = await query('select 1 from session where user_id = $1', [staffId]);
    return result.rowCount;
  });
}

/** A device the Staff member trusted at sign-in (#129): Better Auth's verification row. */
async function trustDevice(staffId: string) {
  await asOwner((query) =>
    query(
      `insert into verification (identifier, value, expires_at)
       values ($1, $2, now() + interval '30 days')`,
      [`trust-device-${randomUUID()}`, staffId],
    ),
  );
}

async function trustedDeviceCount(staffId: string) {
  return asOwner(async (query) => {
    const result = await query(
      `select 1 from verification where identifier like 'trust-device-%' and value = $1`,
      [staffId],
    );
    return result.rowCount;
  });
}

async function signInStatus(email: string, password: string): Promise<number> {
  const res = await send('/api/auth/sign-in/email', { body: { email, password } });
  return res.status;
}

const mailTo = (address: string) => testApp.mailbox.sent.filter((mail) => mail.to === address);

describe('an Admin changing a Member’s email', () => {
  it('sends a link to the new address and a notice to the old one, and changes nothing yet', async () => {
    const admin = await signedIn({ role: 'admin', name: 'Marta Ruiz' });
    const member = await createStaffMember();
    const newEmail = freshEmail();

    const res = await adminChangesEmail(admin.cookie, member, newEmail.toUpperCase());
    expect(res.status).toBe(202);
    expect(await emailOf(member.id)).toBe(member.email);

    const [link] = mailTo(newEmail);
    expect(link?.text).toContain('Marta Ruiz, a Ping Admin, asked to change your Ping email');
    expect(emailChangeTokenFor(testApp.mailbox, newEmail)).toBeTruthy();
    const [notice] = mailTo(member.email);
    expect(notice?.text).toContain(`Marta Ruiz asked to change your Ping email to ${newEmail}.`);
    expect(notice?.text).toContain('If you didn’t ask for this, tell a Ping Admin.');
    expect(notice?.text).not.toContain('#token=');
    expect(await auditRows(member.id)).toEqual([
      { kind: 'admin_email_change_requested', actor_id: admin.staff.id },
    ]);
  });

  it('changes the email when the link is opened, signs the Member out and tells the other Admins', async () => {
    const admin = await signedIn({ role: 'admin', name: 'Marta Ruiz' });
    const otherAdmin = await createStaffMember({ role: 'admin' });
    const member = await createStaffMember({ name: 'Jordi Puig' });
    await signIn(testApp, member);
    await signIn(testApp, member);
    expect(await sessionCount(member.id)).toBe(2);
    await trustDevice(member.id);
    await trustDevice(member.id);
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member, newEmail);

    const published: unknown[] = [];
    const stopWatching = liveHub.watch((event) => published.push(event));
    const res = await confirm(emailChangeTokenFor(testApp.mailbox, newEmail));
    stopWatching();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: newEmail });
    expect(published).toContainEqual({ kind: 'staff.changed', staffId: member.id });

    expect(await emailOf(member.id)).toBe(newEmail);
    expect(await sessionCount(member.id)).toBe(0);
    // Every device they trusted is forgotten, so the next sign-in asks for a code (#129).
    expect(await trustedDeviceCount(member.id)).toBe(0);
    expect(await signInStatus(newEmail, member.password)).toBe(200);
    expect(await auditRows(member.id)).toEqual([
      { kind: 'admin_email_change_requested', actor_id: admin.staff.id },
      { kind: 'admin_changed_email', actor_id: admin.staff.id },
    ]);

    const [told] = mailTo(otherAdmin.email);
    expect(told?.text).toContain('Marta Ruiz changed Jordi Puig’s Ping email.');
    expect(told?.text).not.toContain(newEmail);
    expect(told?.text).not.toContain(member.email);
    // The Admin who made the change isn't told about it.
    expect(mailTo(admin.staff.email)).toEqual([]);
  });

  it('keeps addresses out of the audit record', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member, newEmail);
    await confirm(emailChangeTokenFor(testApp.mailbox, newEmail));

    const rows = await asOwner(async (query) => {
      const result = await query('select * from audit_event where target_staff_id = $1', [
        member.id,
      ]);
      return JSON.stringify(result.rows);
    });
    expect(rows).not.toContain(newEmail);
    expect(rows).not.toContain(member.email);
  });

  it('refuses an address already in use, by anyone, without sending anything', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    for (const other of [
      admin.staff,
      await createStaffMember(),
      await createStaffMember({ invited: true }),
      await createStaffMember({ deactivated: true }),
    ]) {
      const sentBefore = testApp.mailbox.sent.length;
      const res = await adminChangesEmail(admin.cookie, member, other.email.toUpperCase());
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: { code: 'conflict', message: 'Someone in Ping already uses that email.' },
      });
      expect(testApp.mailbox.sent.length).toBe(sentBefore);
    }
    expect(await auditRows(member.id)).toEqual([]);
  });

  it('refuses the Member’s current address on the email field', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    const res = await adminChangesEmail(admin.cookie, member, member.email);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { issues: [{ path: 'email', message: 'That’s already their email.' }] },
    });
  });

  it('keeps the link working when it’s opened where someone else is signed in', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member, newEmail);
    const token = emailChangeTokenFor(testApp.mailbox, newEmail);

    const res = await confirm(token, admin.cookie);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: {
        code: 'conflict',
        message:
          'Someone else is signed in to Ping in this browser. Sign out, or open the link in another browser.',
      },
    });
    expect(await emailOf(member.id)).toBe(member.email);

    expect((await confirm(token)).status).toBe(200);
    expect(await emailOf(member.id)).toBe(newEmail);
  });

  it('works when the Member opens it where they’re signed in, and signs that browser out too', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await signedIn();
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member.staff, newEmail);

    const res = await confirm(emailChangeTokenFor(testApp.mailbox, newEmail), member.cookie);
    expect(res.status).toBe(200);
    expect(await emailOf(member.staff.id)).toBe(newEmail);
    expect(await sessionCount(member.staff.id)).toBe(0);
  });

  it('signs nobody out when the Member changes their own email', async () => {
    const member = await signedIn();
    await trustDevice(member.staff.id);
    const ownEmail = freshEmail();
    await send(`/api/staff/${member.staff.id}/email`, {
      cookie: member.cookie,
      body: { email: ownEmail },
    });

    expect((await confirm(emailChangeTokenFor(testApp.mailbox, ownEmail))).status).toBe(200);
    expect(await emailOf(member.staff.id)).toBe(ownEmail);
    expect(await sessionCount(member.staff.id)).toBe(1);
    expect(await trustedDeviceCount(member.staff.id)).toBe(1);
  });

  it('replaces a link the Member asked for themself, and the other way round', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await signedIn();
    const ownEmail = freshEmail();
    const adminEmail = freshEmail();

    await send(`/api/staff/${member.staff.id}/email`, {
      cookie: member.cookie,
      body: { email: ownEmail },
    });
    const ownToken = emailChangeTokenFor(testApp.mailbox, ownEmail);
    await adminChangesEmail(admin.cookie, member.staff, adminEmail);
    const adminToken = emailChangeTokenFor(testApp.mailbox, adminEmail);
    expect((await confirm(ownToken)).status).toBe(404);

    const laterEmail = freshEmail();
    await send(`/api/staff/${member.staff.id}/email`, {
      cookie: member.cookie,
      body: { email: laterEmail },
    });
    const res = await confirm(adminToken);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: {
        code: 'not_found',
        message: 'This link doesn’t work any more. Ask a Ping Admin to send a new one.',
      },
    });
    expect(await emailOf(member.staff.id)).toBe(member.staff.email);
  });

  it.each([
    [
      'the Admin was made a Member',
      `update staff_member set role = 'member' where id = $1`,
      'admin',
    ],
    [
      'the Admin was Deactivated',
      'update staff_member set deactivated_at = now(), deactivated_by = id where id = $1',
      'admin',
    ],
    [
      'the Member was made an Admin',
      `update staff_member set role = 'admin' where id = $1`,
      'member',
    ],
    [
      'the Member was Deactivated',
      'update staff_member set deactivated_at = now(), deactivated_by = id where id = $1',
      'member',
    ],
  ] as const)('kills the link when %s since it was sent', async (_name, change, who) => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    await signIn(testApp, member);
    await trustDevice(member.id);
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member, newEmail);
    await asOwner((query) => query(change, [who === 'admin' ? admin.staff.id : member.id]));

    const res = await confirm(emailChangeTokenFor(testApp.mailbox, newEmail));
    expect(res.status).toBe(404);
    expect(await emailOf(member.id)).toBe(member.email);
    expect(await sessionCount(member.id)).toBe(1);
    expect(await trustedDeviceCount(member.id)).toBe(1);
  });

  it('says so when the link can’t be sent, and records nothing', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    const newEmail = freshEmail();
    const reportedBefore = testApp.reported.length;
    testApp.mailbox.failingTo = newEmail;
    let res: Response;
    try {
      res = await adminChangesEmail(admin.cookie, member, newEmail);
    } finally {
      testApp.mailbox.failingTo = undefined;
    }
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: {
        code: 'unavailable',
        message: 'We couldn’t send an email to that address. Check it, then try again.',
      },
    });
    expect(testApp.reported.length).toBe(reportedBefore + 1);
    expect(mailTo(member.email)).toEqual([]);
    expect(await auditRows(member.id)).toEqual([]);
    const links = await asOwner(async (query) => {
      const result = await query(
        `select 1 from verification where identifier like 'email-change:%' and value = $1`,
        [member.id],
      );
      return result.rowCount;
    });
    expect(links).toBe(0);
  });

  it('goes ahead when the old address can’t be emailed, and reports it', async () => {
    const admin = await signedIn({ role: 'admin' });
    const member = await createStaffMember();
    const newEmail = freshEmail();
    const reportedBefore = testApp.reported.length;
    testApp.mailbox.failingTo = member.email;
    let res: Response;
    try {
      res = await adminChangesEmail(admin.cookie, member, newEmail);
    } finally {
      testApp.mailbox.failingTo = undefined;
    }
    expect(res.status).toBe(202);
    expect(testApp.reported.length).toBe(reportedBefore + 1);
    expect((await confirm(emailChangeTokenFor(testApp.mailbox, newEmail))).status).toBe(200);
    expect(await emailOf(member.id)).toBe(newEmail);
  });

  it('finishes the change when another Admin can’t be told, and reports it', async () => {
    const admin = await signedIn({ role: 'admin' });
    const otherAdmin = await createStaffMember({ role: 'admin' });
    const member = await createStaffMember();
    const newEmail = freshEmail();
    await adminChangesEmail(admin.cookie, member, newEmail);
    const reportedBefore = testApp.reported.length;
    testApp.mailbox.failingTo = otherAdmin.email;
    let res: Response;
    try {
      res = await confirm(emailChangeTokenFor(testApp.mailbox, newEmail));
    } finally {
      testApp.mailbox.failingTo = undefined;
    }
    expect(res.status).toBe(200);
    expect(testApp.reported.length).toBe(reportedBefore + 1);
    expect(await emailOf(member.id)).toBe(newEmail);
  });
});

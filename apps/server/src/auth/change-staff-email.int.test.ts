// `pnpm staff:change-email` (#129): recovery for a Staff member who lost their inbox.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createStaffMember } from '../db/test-support';
import { createTestApp, jsonHeaders, signIn, type TestApp } from '../test/test-app';
import { changeStaffEmail } from './queries';

let testApp: TestApp;
beforeAll(() => {
  testApp = createTestApp();
});
afterAll(async () => {
  await testApp.close();
});

const freshEmail = () => `moved-${randomUUID()}@example.test`;

function change(currentEmail: string, newEmail: string) {
  return changeStaffEmail(testApp.database.authDb, { currentEmail, newEmail });
}

async function addTrustedDevice(staffId: string): Promise<void> {
  await asOwner((query) =>
    query(
      `insert into verification (identifier, value, expires_at)
       values ($1, $2, now() + interval '30 days')`,
      [`trust-device-${randomUUID()}`, staffId],
    ),
  );
}

async function count(sql: string, params: unknown[]): Promise<number> {
  return asOwner(async (query) => (await query(sql, params)).rowCount ?? 0);
}

describe('changeStaffEmail', () => {
  it('moves the Staff member to the new address, which they then sign in with', async () => {
    const member = await createStaffMember();
    const newEmail = freshEmail();
    expect(await change(member.email.toUpperCase(), newEmail)).toEqual({
      changed: true,
      staffId: member.id,
    });
    expect(await signIn(testApp, { email: newEmail, password: member.password })).toContain(
      'session_token',
    );
    await expect(signIn(testApp, member)).rejects.toThrow('401');
  });

  it('signs them out everywhere and forgets their trusted devices and email-change links', async () => {
    const member = await createStaffMember();
    const cookie = await signIn(testApp, member);
    await addTrustedDevice(member.id);
    await asOwner((query) =>
      query(
        `insert into verification (identifier, value, expires_at)
         values ($1, $2, now() + interval '1 hour')`,
        [`email-change:${randomUUID()}`, member.id],
      ),
    );
    const other = await createStaffMember();
    await addTrustedDevice(other.id);

    await change(member.email, freshEmail());

    const session = await testApp.app.request('/api/auth/get-session', {
      headers: jsonHeaders({ cookie }),
    });
    expect(await session.json()).toBeNull();
    expect(await count('select 1 from session where user_id = $1', [member.id])).toBe(0);
    expect(await count('select 1 from verification where value = $1', [member.id])).toBe(0);
    // Nobody else's trusted devices go.
    expect(await count('select 1 from verification where value = $1', [other.id])).toBe(1);
  });

  it('records email_changed as a system action, with no email in it', async () => {
    const member = await createStaffMember();
    const newEmail = freshEmail();
    await change(member.email, newEmail);
    const rows = await asOwner(async (query) => {
      const result = await query<{ actor_id: string | null; row: string }>(
        `select actor_id, a::text as row from audit_event a
         where kind = 'email_changed' and target_staff_id = $1`,
        [member.id],
      );
      return result.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.actor_id).toBeNull();
    expect(rows[0]?.row).not.toContain(newEmail);
    expect(rows[0]?.row).not.toContain(member.email);
  });

  it.each([
    ['an Active', {}],
    ['an Invited', { invited: true }],
    ['a Deactivated', { deactivated: true }],
  ])('refuses an address %s Staff member uses, ignoring case', async (_who, options) => {
    const member = await createStaffMember();
    const holder = await createStaffMember(options);
    expect(await change(member.email, holder.email.toUpperCase())).toEqual({
      changed: false,
      reason: 'email-in-use',
    });
    expect(
      await count('select 1 from "user" where id = $1 and email = $2', [member.id, member.email]),
    ).toBe(1);
  });

  it('refuses an unknown current address', async () => {
    expect(await change(freshEmail(), freshEmail())).toEqual({
      changed: false,
      reason: 'unknown-email',
    });
  });
});

// The catalog guard: CI fails if the migrated schema lets either app role, or the read-only
// ping_reader, around row-level security. Run against the template's schema, as the owner.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asOwner, createScratchDatabase, dropDatabase } from '../db/test-support';
import { findCatalogViolations } from './catalog';

describe('catalog guard', () => {
  it('finds no violations in the migrated schema', async () => {
    expect(await asOwner(findCatalogViolations)).toEqual([]);
  });
});

// Proves the guard can fail: every check is broken once in a scratch clone.
describe('catalog guard on a broken schema', () => {
  const roleName = `ping_test_role_${randomUUID().slice(0, 8)}`;
  const missingRole = `ping_test_missing_${randomUUID().slice(0, 8)}`;
  let scratch: string;
  let violations: string[];

  beforeAll(async () => {
    scratch = await createScratchDatabase();
    violations = await asOwner(async (query) => {
      await query('create table public.no_rls (id int)');
      await query('create table public.rls_not_forced (id int)');
      await query('alter table public.rls_not_forced enable row level security');
      await query(`create policy p on public.rls_not_forced using (true)`);
      await query('create table public.no_policy (id int)');
      await query('alter table public.no_policy enable row level security');
      await query('alter table public.no_policy force row level security');
      await query('create table public.app_owned (id int)');
      await query('alter table public.app_owned owner to ping_app');
      await query(
        'create function public.unlisted() returns int language sql security definer set search_path = pg_catalog as $$ select 1 $$',
      );
      await query(
        `create or replace function public.current_staff_is_admin() returns boolean
           language sql stable security definer as $$ select false $$`,
      );
      // Roles are cluster-wide, so the role checks run against a throwaway role, never
      // by changing ping_app or ping_system under other tests' feet.
      await query(`create role ${roleName} superuser bypassrls`);
      await query(`grant ping_app to ${roleName}`);
      return findCatalogViolations(query, ['ping_app', roleName, missingRole]);
    }, scratch);
  });

  afterAll(async () => {
    await dropDatabase(scratch);
    await asOwner((query) => query(`drop role if exists ${roleName}`));
  });

  it.each([
    'table no_rls lacks row-level security',
    'table no_rls lacks FORCE ROW LEVEL SECURITY',
    'table no_rls has no policy',
    'table rls_not_forced lacks FORCE ROW LEVEL SECURITY',
    'table no_policy has no policy',
    'role ping_app owns public.app_owned',
    'SECURITY DEFINER function unlisted is not in the allowlist',
    'SECURITY DEFINER function current_staff_is_admin has no pinned search_path',
  ])('reports: %s', (violation) => {
    expect(violations).toContain(violation);
  });

  it('reports a role that is a superuser, bypasses RLS, is a member of another role, or is missing', () => {
    expect(violations).toEqual(
      expect.arrayContaining([
        `role ${roleName} is a superuser`,
        `role ${roleName} has BYPASSRLS`,
        `role ${roleName} is a member of ping_app`,
        `role ${missingRole} is missing`,
      ]),
    );
  });
});

// ping_reader is read-only: it may hold SELECT policies on the reader's tables and SELECT
// on those tables and the user's name, and nothing else. Each case breaks the catalog once
// as the owner, in a transaction that is rolled back.
describe('catalog guard on ping_reader', () => {
  async function violationsAfter(...statements: string[]): Promise<string[]> {
    return asOwner(async (query) => {
      await query('begin');
      try {
        for (const statement of statements) await query(statement);
        return await findCatalogViolations(query);
      } finally {
        await query('rollback');
      }
    });
  }

  it.each([
    {
      name: 'a policy that is not FOR SELECT',
      statements: ['create policy x on thread for all to ping_reader using (true)'],
      violation: 'ping_reader is in non-SELECT policy x on thread',
    },
    {
      name: 'a policy on a table the reader may not read',
      statements: ['create policy x on ping for select to ping_reader using (true)'],
      violation: 'ping_reader is in policy x on ping, which it may not read',
    },
    {
      name: 'a reader table with no SELECT policy for it',
      statements: ['alter policy channel_select on channel to ping_app'],
      violation: 'ping_reader has no SELECT policy on channel',
    },
    {
      name: 'a copied policy that drifts from its source',
      statements: [
        'drop policy thread_reader_select on thread',
        'create policy thread_reader_select on thread for select to ping_reader using (true)',
      ],
      violation: 'thread_reader_select no longer matches thread_visible',
    },
    {
      name: 'a source policy that drifts from its copy',
      statements: ['alter policy thread_response_visible on thread_response using (true)'],
      violation: 'thread_response_reader_select no longer matches thread_response_visible',
    },
    {
      name: 'SELECT on another table',
      statements: ['grant select on session to ping_reader'],
      violation: 'ping_reader has an unexpected privilege: SELECT on session',
    },
    {
      name: 'a write privilege on a reader table',
      statements: ['grant update on thread to ping_reader'],
      violation: 'ping_reader has an unexpected privilege: UPDATE on thread',
    },
    {
      name: 'SELECT on another column of user',
      statements: ['grant select (email) on "user" to ping_reader'],
      violation: 'ping_reader has an unexpected privilege: SELECT on user.email',
    },
    {
      name: 'an extra policy that names ping_reader',
      statements: ['create policy y on thread for select to ping_reader using (true)'],
      violation: 'ping_reader is in unexpected policy y on thread',
    },
    {
      name: 'a policy on a reader table that applies to PUBLIC',
      statements: ['create policy y on thread for select to public using (true)'],
      violation: 'policy y on thread applies to PUBLIC',
    },
    {
      name: 'a grant option',
      statements: ['grant select on thread to ping_reader with grant option'],
      violation: 'ping_reader can grant SELECT on thread',
    },
    {
      name: 'a missing grant',
      statements: ['revoke select on thread_response from ping_reader'],
      violation: 'ping_reader lacks a privilege: SELECT on thread_response',
    },
    {
      name: 'a SECURITY DEFINER function it can execute through PUBLIC',
      statements: [
        `create function public.reader_guard_probe() returns int language sql security definer as 'select 1'`,
        'grant execute on function public.reader_guard_probe() to public',
      ],
      violation: 'ping_reader can execute SECURITY DEFINER function reader_guard_probe',
    },
    {
      name: 'a SECURITY DEFINER function in another schema',
      statements: [
        'create schema reader_guard_probe',
        `create function reader_guard_probe.f() returns int language sql security definer
           set search_path = pg_catalog as 'select 1'`,
      ],
      violation: 'ping_reader can execute SECURITY DEFINER function reader_guard_probe.f',
    },
    {
      name: 'a table granted to PUBLIC',
      statements: ['grant select on session to public'],
      violation: 'ping_reader can SELECT on session',
    },
    {
      name: 'a column granted to PUBLIC',
      statements: ['grant select (email) on "user" to public'],
      violation: 'ping_reader can SELECT on user.email',
    },
    {
      name: 'a write on one of its tables granted to PUBLIC',
      statements: ['grant update on thread to public'],
      violation: 'ping_reader can UPDATE on thread',
    },
    {
      name: 'CREATE on schema public',
      statements: ['grant create on schema public to ping_reader'],
      violation: 'ping_reader can create objects in schema public',
    },
  ])('reports $name', async ({ statements, violation }) => {
    expect(await violationsAfter(...statements)).toContain(violation);
  });
});

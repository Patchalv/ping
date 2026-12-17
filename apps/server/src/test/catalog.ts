// The catalog guard's checks. It reads pg_catalog and lists every way the database could
// let ping_app or ping_system past row-level security (docs/spec/testing.md). It also checks
// that ping_reader, the read-only role for the Thread reader, can only read what it is meant to.
//
// Changing any allowlist weakens the guard: list it under **Permission changes** in the PR.
import type { Query } from '../db/test-support';

/**
 * Better Auth's tables, the only tables in public without row-level security. rate_limit holds
 * the limiter's per-IP counts, and two_factor the One-time password lockout's counts (#129).
 */
const TABLES_WITHOUT_RLS = [
  'account',
  'rate_limit',
  'session',
  'two_factor',
  'user',
  'verification',
];

/**
 * Every SECURITY DEFINER function: the system functions (permissions.md › System
 * functions) and the policy helpers. Each must pin its search_path.
 */
const SECURITY_DEFINER_FUNCTIONS = [
  // Policy helper: is the acting Staff member an active Admin?
  'current_staff_is_admin',
  // Policy helper: is the acting Staff member an existing, active Staff member?
  'current_staff_is_active',
  // Policy helper: is there an active Admin other than the acting Staff member? (#35)
  'another_active_admin_exists',
  // Policy helpers: the Channels the acting Staff member is an active member, or Channel
  // admin, of. Set-returning, so policies run them once per statement (#31, ADR 0005).
  'current_staff_channel_ids',
  'current_staff_admin_channel_ids',
  // System function: a Channel and its first Channel admin, together (#31).
  'create_channel',
  // System function: the Deactivation clean-up, promotion and archiving, in every Channel (#35).
  'deactivate_staff_member',
  // System function: a company Admin appoints or removes a Channel admin of a Public
  // channel (#37).
  'admin_set_channel_admin',
  // System function: a Channel admin turns a Public channel Private, which starts its
  // System thread and Pings its members (#42).
  'make_channel_private',
  // System functions: a Channel admin, or a company Admin on a Public channel or a Private
  // one they're in, archives a Channel (starting its System thread and Pinging its
  // members) or unarchives it (#43).
  'archive_channel',
  'unarchive_channel',
  // System function: the Ping fan-out for a new Thread or Thread Response (#46), and for
  // Mentions, including those an edit adds (#49).
  'fan_out_pings',
  // System function: the losing-access clean-up, called when someone leaves or is removed (#46).
  'clean_up_lost_access',
];

const APP_ROLES = ['ping_app', 'ping_system', 'ping_reader'];

/**
 * The tables ping_reader may SELECT from, in full, each with the one policy that lets it. Any
 * other policy for ping_reader, or for PUBLIC, on these tables is ORed in and is a violation.
 */
const READER_POLICIES: Record<string, string> = {
  channel: 'channel_select',
  staff_member: 'staff_member_select',
  attachment: 'attachment_visible',
  thread: 'thread_reader_select',
  thread_response: 'thread_response_reader_select',
};
const READER_TABLES = Object.keys(READER_POLICIES);

/** The only columns of Better Auth's `user` table ping_reader may read: names, no email. */
const READER_USER_COLUMNS = ['id', 'name'];

/**
 * ping_reader's SELECT policies that copy a FOR ALL policy's expression, because the original
 * also allows writes. Each copy must keep the same USING expression as its source.
 */
const READER_COPIED_POLICIES = [
  { table: 'thread', copy: 'thread_reader_select', source: 'thread_visible' },
  {
    table: 'thread_response',
    copy: 'thread_response_reader_select',
    source: 'thread_response_visible',
  },
];

/** The only SECURITY DEFINER functions ping_reader may execute: the helpers its policies call. */
const READER_HELPER_FUNCTIONS = ['current_staff_is_active', 'current_staff_channel_ids'];

/** A pg_namespace `n` condition: outside the schemas Postgres owns. */
const OUTSIDE_SYSTEM_SCHEMAS = `n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'`;

/** `appRoles` is overridable only so the guard's own test can use a throwaway role. */
export async function findCatalogViolations(
  query: Query,
  appRoles: string[] = APP_ROLES,
): Promise<string[]> {
  const violations: string[] = [];

  const roles = await query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
    'select rolname, rolsuper, rolbypassrls from pg_roles where rolname = any($1)',
    [appRoles],
  );
  for (const name of appRoles) {
    const role = roles.rows.find((r) => r.rolname === name);
    if (!role) violations.push(`role ${name} is missing`);
    else {
      if (role.rolsuper) violations.push(`role ${name} is a superuser`);
      if (role.rolbypassrls) violations.push(`role ${name} has BYPASSRLS`);
    }
  }

  // Membership would hand a role another role's attributes or ownership.
  const memberships = await query<{ member: string; granted: string }>(
    `select m.rolname as member, g.rolname as granted
       from pg_auth_members a
       join pg_roles m on m.oid = a.member
       join pg_roles g on g.oid = a.roleid
      where m.rolname = any($1)`,
    [appRoles],
  );
  for (const { member, granted } of memberships.rows) {
    violations.push(`role ${member} is a member of ${granted}`);
  }

  const owned = await query<{ owner: string; relname: string; nspname: string }>(
    `select pg_get_userbyid(c.relowner) as owner, c.relname, n.nspname
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where pg_get_userbyid(c.relowner) = any($1)`,
    [appRoles],
  );
  for (const { owner, nspname, relname } of owned.rows) {
    violations.push(`role ${owner} owns ${nspname}.${relname}`);
  }

  const tables = await query<{
    relname: string;
    relrowsecurity: boolean;
    relforcerowsecurity: boolean;
    policies: number;
  }>(
    `select c.relname, c.relrowsecurity, c.relforcerowsecurity,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname`,
  );
  for (const table of tables.rows) {
    if (TABLES_WITHOUT_RLS.includes(table.relname)) continue;
    if (!table.relrowsecurity) violations.push(`table ${table.relname} lacks row-level security`);
    if (!table.relforcerowsecurity) {
      violations.push(`table ${table.relname} lacks FORCE ROW LEVEL SECURITY`);
    }
    if (table.policies === 0) violations.push(`table ${table.relname} has no policy`);
  }

  // Every SECURITY DEFINER function outside the system schemas, wherever it lives.
  const definers = await query<{ nspname: string; proname: string; proconfig: string[] | null }>(
    `select n.nspname, p.proname, p.proconfig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and ${OUTSIDE_SYSTEM_SCHEMAS}`,
  );
  for (const fn of definers.rows) {
    const name = fn.nspname === 'public' ? fn.proname : `${fn.nspname}.${fn.proname}`;
    if (!SECURITY_DEFINER_FUNCTIONS.includes(name)) {
      violations.push(`SECURITY DEFINER function ${name} is not in the allowlist`);
    }
    if (!(fn.proconfig ?? []).some((setting) => setting.startsWith('search_path='))) {
      violations.push(`SECURITY DEFINER function ${name} has no pinned search_path`);
    }
  }

  violations.push(...(await findReaderViolations(query)));

  return violations;
}

/** ping_reader holds SELECT policies on, and SELECT grants for, the reader's tables and nothing more. */
async function findReaderViolations(query: Query): Promise<string[]> {
  const violations: string[] = [];

  const policies = await query<{ tablename: string; policyname: string; cmd: string }>(
    `select tablename, policyname, cmd from pg_policies
      where schemaname = 'public' and 'ping_reader' = any(roles)`,
  );
  for (const { tablename, policyname, cmd } of policies.rows) {
    if (cmd !== 'SELECT') {
      violations.push(`ping_reader is in non-SELECT policy ${policyname} on ${tablename}`);
    } else if (!READER_TABLES.includes(tablename)) {
      violations.push(
        `ping_reader is in policy ${policyname} on ${tablename}, which it may not read`,
      );
    } else if (READER_POLICIES[tablename] !== policyname) {
      violations.push(`ping_reader is in unexpected policy ${policyname} on ${tablename}`);
    }
  }
  for (const table of READER_TABLES) {
    // An ALL policy would let it read too, but it is reported above.
    if (!policies.rows.some((p) => p.tablename === table && ['SELECT', 'ALL'].includes(p.cmd))) {
      violations.push(`ping_reader has no SELECT policy on ${table}`);
    }
  }

  // A policy for PUBLIC would reach ping_reader too, whatever its name.
  const publicPolicies = await query<{ tablename: string; policyname: string }>(
    `select tablename, policyname from pg_policies
      where schemaname = 'public' and tablename = any($1) and 'public' = any(roles)`,
    [READER_TABLES],
  );
  for (const { tablename, policyname } of publicPolicies.rows) {
    violations.push(`policy ${policyname} on ${tablename} applies to PUBLIC`);
  }

  // A copy of a policy is only safe while it matches its source. Postgres stores a
  // normalised expression, so equal source text gives equal qual.
  const quals = await query<{ tablename: string; policyname: string; qual: string | null }>(
    `select tablename, policyname, qual from pg_policies where schemaname = 'public'`,
  );
  const qualOf = (table: string, policy: string) =>
    quals.rows.find((p) => p.tablename === table && p.policyname === policy)?.qual;
  for (const { table, copy, source } of READER_COPIED_POLICIES) {
    const copyQual = qualOf(table, copy);
    if (copyQual == null || copyQual !== qualOf(table, source)) {
      violations.push(`${copy} no longer matches ${source}`);
    }
  }

  // What ping_reader itself holds, grant options included. aclexplode reads the grants
  // directly, so a table-level grant isn't repeated for each of its columns. PUBLIC's
  // privileges are checked below.
  const tableGrants = await query<{
    relname: string;
    privilege_type: string;
    is_grantable: boolean;
  }>(
    `select c.relname, a.privilege_type, a.is_grantable
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join lateral aclexplode(c.relacl) a
      where n.nspname = 'public' and a.grantee = (select oid from pg_roles where rolname = 'ping_reader')`,
  );
  const columnGrants = await query<{
    relname: string;
    attname: string;
    privilege_type: string;
    is_grantable: boolean;
  }>(
    `select c.relname, att.attname, a.privilege_type, a.is_grantable
       from pg_attribute att
       join pg_class c on c.oid = att.attrelid
       join pg_namespace n on n.oid = c.relnamespace
       cross join lateral aclexplode(att.attacl) a
      where n.nspname = 'public' and a.grantee = (select oid from pg_roles where rolname = 'ping_reader')`,
  );
  const held = [
    ...tableGrants.rows.map((g) => `${g.privilege_type} on ${g.relname}`),
    ...columnGrants.rows.map((g) => `${g.privilege_type} on ${g.relname}.${g.attname}`),
  ];
  const grantable = [
    ...tableGrants.rows
      .filter((g) => g.is_grantable)
      .map((g) => `${g.privilege_type} on ${g.relname}`),
    ...columnGrants.rows
      .filter((g) => g.is_grantable)
      .map((g) => `${g.privilege_type} on ${g.relname}.${g.attname}`),
  ];
  const expected = [
    ...READER_TABLES.map((table) => `SELECT on ${table}`),
    ...READER_USER_COLUMNS.map((column) => `SELECT on user.${column}`),
  ];
  for (const privilege of held.filter((p) => !expected.includes(p))) {
    violations.push(`ping_reader has an unexpected privilege: ${privilege}`);
  }
  for (const privilege of grantable) {
    violations.push(`ping_reader can grant ${privilege}`);
  }
  for (const privilege of expected.filter((p) => !held.includes(p))) {
    violations.push(`ping_reader lacks a privilege: ${privilege}`);
  }

  // What ping_reader can actually do, counting grants to PUBLIC: a table-level privilege on
  // anything but its five tables, or a column-level one beyond user.id and user.name.
  const tablePrivileges = await query<{ nspname: string; relname: string; privilege: string }>(
    `select n.nspname, c.relname, priv as privilege
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                               'REFERENCES', 'TRIGGER']) priv
      where c.relkind in ('r', 'p', 'v', 'm', 'f') and ${OUTSIDE_SYSTEM_SCHEMAS}
        and has_table_privilege('ping_reader', c.oid, priv)`,
  );
  const columnPrivileges = await query<{
    nspname: string;
    relname: string;
    attname: string;
    privilege: string;
  }>(
    `select n.nspname, c.relname, att.attname, priv as privilege
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute att on att.attrelid = c.oid and att.attnum > 0 and not att.attisdropped
       cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) priv
      where c.relkind in ('r', 'p', 'v', 'm', 'f') and ${OUTSIDE_SYSTEM_SCHEMAS}
        and has_column_privilege('ping_reader', c.oid, att.attnum, priv)
        and not has_table_privilege('ping_reader', c.oid, priv)`,
  );
  const qualified = (schema: string, name: string) =>
    schema === 'public' ? name : `${schema}.${name}`;
  for (const p of tablePrivileges.rows) {
    const table = qualified(p.nspname, p.relname);
    if (!(p.privilege === 'SELECT' && READER_TABLES.includes(table))) {
      violations.push(`ping_reader can ${p.privilege} on ${table}`);
    }
  }
  for (const p of columnPrivileges.rows) {
    const table = qualified(p.nspname, p.relname);
    const allowed =
      p.privilege === 'SELECT' && table === 'user' && READER_USER_COLUMNS.includes(p.attname);
    if (!allowed) violations.push(`ping_reader can ${p.privilege} on ${table}.${p.attname}`);
  }

  // SECURITY DEFINER functions run with their owner's rights, so one that ping_reader can
  // execute (directly or through PUBLIC), in any schema, could reach what its grants don't.
  const definers = await query<{ nspname: string; proname: string }>(
    `select n.nspname, p.proname from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where p.prosecdef and ${OUTSIDE_SYSTEM_SCHEMAS}
        and not (n.nspname = 'public' and p.proname = any($1))
        and has_function_privilege('ping_reader', p.oid, 'EXECUTE')`,
    [READER_HELPER_FUNCTIONS],
  );
  for (const { nspname, proname } of definers.rows) {
    violations.push(
      `ping_reader can execute SECURITY DEFINER function ${qualified(nspname, proname)}`,
    );
  }

  const canCreate = await query<{ can: boolean }>(
    `select has_schema_privilege('ping_reader', 'public', 'CREATE') as can`,
  );
  if (canCreate.rows[0]?.can) violations.push('ping_reader can create objects in schema public');

  return violations;
}

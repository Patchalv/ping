// Integration-test plumbing. It lives in db/ because it opens raw connections, which
// dependency-cruiser allows nowhere else. Tests only: nothing in the running app imports it.
//
// Migrations run once into a template database. Each Vitest worker clones it
// (CREATE DATABASE … TEMPLATE) and every test seeds its own fixtures with fresh UUIDs.
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { ResolvePolicy } from '@ping/shared';
import { hashPassword } from 'better-auth/crypto';
import pg from 'pg';
import { LOCAL_ROLE_PASSWORDS } from '../config';
import { runMigrations } from './migrate';

/** The owner's server URL. Any database name in it is ignored. */
const serverUrl = process.env.TEST_DATABASE_URL ?? 'postgres://ping:ping@localhost:5432/postgres';
/** PgBouncer in transaction mode with default_pool_size=1 (compose: pgbouncer-test). */
const pgbouncerUrl = process.env.TEST_PGBOUNCER_URL ?? 'postgres://localhost:6433';

// One Postgres serves every worktree, so names carry a hash of this checkout's path.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const prefix = `ping_test_${createHash('sha256').update(repoRoot).digest('hex').slice(0, 8)}`;
const templateName = `${prefix}_template`;

function urlFor(database: string, user?: { name: string; password: string }, base = serverUrl) {
  const url = new URL(base);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user.name;
    url.password = user.password;
  }
  return url.toString();
}

async function withServerClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: urlFor('postgres') });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** globalSetup: drop this checkout's old test databases and build a fresh template. */
export async function buildTemplate(): Promise<void> {
  await withServerClient(async (client) => {
    const old = await client.query<{ datname: string }>(
      'select datname from pg_database where datname like $1',
      [`${prefix}\\_%`],
    );
    for (const { datname } of old.rows) {
      await client.query(
        `drop database if exists ${client.escapeIdentifier(datname)} with (force)`,
      );
    }
    await client.query(`create database ${client.escapeIdentifier(templateName)}`);
  });
  await runMigrations(urlFor(templateName), { rolePasswords: LOCAL_ROLE_PASSWORDS });
}

/** Clones the template into `name`, retrying while another clone holds the template. */
export async function cloneTemplate(name: string): Promise<void> {
  await withServerClient(async (client) => {
    for (let attempt = 0; ; attempt++) {
      try {
        await client.query(
          `create database ${client.escapeIdentifier(name)} template ${client.escapeIdentifier(templateName)}`,
        );
        return;
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === '42P04') return; // already exists
        if (code !== '55006' || attempt >= 50) throw error; // 55006: template in use
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  });
}

export async function dropDatabase(name: string): Promise<void> {
  await withServerClient((client) =>
    client.query(`drop database if exists ${client.escapeIdentifier(name)} with (force)`),
  );
}

/** A fresh, uniquely named clone, for tests that change the schema. Drop it afterwards. */
export async function createScratchDatabase(): Promise<string> {
  const name = `${prefix}_scratch_${randomUUID().slice(0, 8)}`;
  await cloneTemplate(name);
  return name;
}

/** This worker's database. */
export function workerDatabaseName(): string {
  return `${prefix}_w${process.env.VITEST_POOL_ID ?? '1'}`;
}

export type TestUrls = {
  owner: string;
  app: string;
  system: string;
  reader: string;
  appViaPgBouncer: string;
};

export function testUrls(database = workerDatabaseName()): TestUrls {
  const app = { name: 'ping_app', password: LOCAL_ROLE_PASSWORDS.pingApp };
  return {
    owner: urlFor(database),
    app: urlFor(database, app),
    system: urlFor(database, { name: 'ping_system', password: LOCAL_ROLE_PASSWORDS.pingSystem }),
    reader: urlFor(database, { name: 'ping_reader', password: LOCAL_ROLE_PASSWORDS.pingReader }),
    appViaPgBouncer: urlFor(database, app, pgbouncerUrl),
  };
}

export type Query = <R extends pg.QueryResultRow = Record<string, unknown>>(
  text: string,
  values?: unknown[],
) => Promise<pg.QueryResult<R>>;

/** Runs `fn` with a raw connection to `url`, closing it afterwards. */
async function withConnection<T>(url: string, fn: (query: Query) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn((text, values) => client.query(text, values));
  } finally {
    await client.end();
  }
}

/**
 * The owner's connections to this worker's own database, reused: the permission matrix
 * calls asOwner several times a row, and a fresh connection costs a backend and a SCRAM
 * handshake each time. Only the worker's database is pooled, so the template and any
 * scratch database never hold an idle connection.
 */
let ownerPool: pg.Pool | undefined;

/** Ends the pooled owner connections. worker-setup.ts calls it after each test file. */
export async function endOwnerPool(): Promise<void> {
  const pool = ownerPool;
  ownerPool = undefined;
  await pool?.end();
}

/**
 * Runs `fn` on a pooled owner connection. DISCARD ALL resets the session before the
 * connection goes back; it fails inside an open transaction, and then the connection is
 * closed instead of reused.
 */
async function withPooledOwner<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  if (!ownerPool) {
    ownerPool = new pg.Pool({ connectionString: testUrls().owner, allowExitOnIdle: true });
    // An idle connection the server drops is replaced on the next connect; don't crash.
    ownerPool.on('error', () => {});
  }
  const client = await ownerPool.connect();
  let reusable = false;
  try {
    const result = await fn((text, values) => client.query(text, values));
    await client.query('discard all');
    reusable = true;
    return result;
  } finally {
    client.release(!reusable);
  }
}

export function asOwner<T>(fn: (query: Query) => Promise<T>, database?: string): Promise<T> {
  return database === undefined
    ? withPooledOwner(fn)
    : withConnection(testUrls(database).owner, fn);
}

/**
 * The RLS-suite harness: connects as ping_app with no server code involved, sets
 * app.staff_id (unless `staffId` is null) and runs `fn` in one transaction, which is
 * rolled back. A statement that fails rolls the whole case back too.
 */
export async function asPingApp<T>(
  staffId: string | null,
  fn: (query: Query) => Promise<T>,
): Promise<T> {
  return withConnection(testUrls().app, async (query) => {
    await query('begin');
    try {
      if (staffId !== null) {
        await query(`select set_config('app.staff_id', $1, true)`, [staffId]);
      }
      return await fn(query);
    } finally {
      await query('rollback');
    }
  });
}

/** Like asPingApp, as ping_reader: the read-only role the Thread reader CLI connects as. */
export async function asPingReader<T>(
  staffId: string | null,
  fn: (query: Query) => Promise<T>,
): Promise<T> {
  return withConnection(testUrls().reader, async (query) => {
    // Read write on purpose: the role defaults to read-only transactions, which would mask
    // the grants and policies this suite checks. The default has its own case.
    await query('begin read write');
    try {
      if (staffId !== null) {
        await query(`select set_config('app.staff_id', $1, true)`, [staffId]);
      }
      return await fn(query);
    } finally {
      await query('rollback');
    }
  });
}

/** Like asPingApp, as ping_system, which never sets app.staff_id. Rolled back. */
export async function asPingSystem<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  return withConnection(testUrls().system, async (query) => {
    await query('begin');
    try {
      return await fn(query);
    } finally {
      await query('rollback');
    }
  });
}

export type StaffFixture = {
  id: string;
  name: string;
  email: string;
  password: string;
  role: 'admin' | 'member';
};

/** The password every test Staff member gets. Twelve characters or more, as Better Auth requires. */
export const TEST_PASSWORD = 'test-password-for-ping';
let testPasswordHash: Promise<string> | undefined;

/**
 * Inserts a Better Auth user with an email-and-password account and its staff_member row,
 * as the owner. `deactivated` marks them Deactivated by a fresh Admin.
 */
export async function createStaffMember(
  options: {
    role?: 'admin' | 'member';
    name?: string;
    invited?: boolean;
    deactivated?: boolean;
  } = {},
): Promise<StaffFixture> {
  const id = randomUUID();
  const fixture: StaffFixture = {
    id,
    name: options.name ?? `Test Staff ${id.slice(0, 8)}`,
    email: `staff-${id}@example.test`,
    password: TEST_PASSWORD,
    role: options.role ?? 'member',
  };
  testPasswordHash ??= hashPassword(TEST_PASSWORD);
  const passwordHash = await testPasswordHash;
  const deactivatedBy = options.deactivated
    ? (await createStaffMember({ role: 'admin' })).id
    : null;

  await asOwner(async (query) => {
    await query('begin');
    await query('insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)', [
      id,
      fixture.name,
      fixture.email,
    ]);
    await query(
      `insert into account (account_id, provider_id, user_id, password) values ($1, 'credential', $2, $3)`,
      [id, id, passwordHash],
    );
    // Created when an invite is accepted: the One-time password lockout counts in it (#129).
    if (!options.invited) await query('insert into two_factor (user_id) values ($1)', [id]);
    await query(
      `insert into staff_member (id, role, joined_at, deactivated_at, deactivated_by)
       values ($1, $2, $3, $4, $5)`,
      [
        id,
        fixture.role,
        options.invited ? null : new Date(),
        deactivatedBy ? new Date() : null,
        deactivatedBy,
      ],
    );
    await query('commit');
  });
  return fixture;
}

/** An Invited Staff member with a live invite (token hash random), inserted as the owner. */
export async function createInvitedStaffMember(): Promise<StaffFixture> {
  const invited = await createStaffMember({ invited: true });
  await asOwner((query) =>
    query(
      `insert into staff_invite (staff_id, token_hash, expires_at)
       values ($1, $2, now() + interval '7 days')`,
      [invited.id, randomUUID()],
    ),
  );
  return invited;
}

export type ChannelFixture = { id: string; name: string };

/**
 * Inserts a Channel and its members as the owner, behind row-level security. The first
 * member listed with `channelAdmin: true` is its creator; without one, the creator is a
 * fresh Staff member who isn't a member.
 */
export async function insertChannel(
  options: {
    visibility?: 'public' | 'private';
    name?: string;
    archived?: boolean;
    resolvePolicy?: ResolvePolicy;
    members?: { staffId: string; channelAdmin?: boolean }[];
  } = {},
): Promise<ChannelFixture> {
  const id = randomUUID();
  const name = options.name ?? `Test channel ${id.slice(0, 8)}`;
  const members = options.members ?? [];
  const createdBy = members.find((m) => m.channelAdmin)?.staffId ?? (await createStaffMember()).id;
  await asOwner(async (query) => {
    await query('begin');
    await query(
      `insert into channel (id, name, description, visibility, created_by, archived_at, archived_by, resolve_policy)
       values ($1, $2, '', $3, $4, $5, $6, $7)`,
      [
        id,
        name,
        options.visibility ?? 'public',
        createdBy,
        options.archived ? new Date() : null,
        options.archived ? createdBy : null,
        options.resolvePolicy ?? 'any_member',
      ],
    );
    for (const member of members) {
      await query(
        `insert into channel_member (channel_id, staff_id, is_channel_admin) values ($1, $2, $3)`,
        [id, member.staffId, member.channelAdmin ?? false],
      );
    }
    await query('commit');
  });
  return { id, name };
}

export type ThreadFixture = { id: string; channelId: string; title: string };

/**
 * Inserts an ordinary Thread as the owner, behind row-level security. `createdAt` and
 * `latestActivityAt` let a test order Threads without waiting; `resolved` marks it
 * Resolved by its author.
 */
export async function insertThread(options: {
  channelId: string;
  authorId: string;
  title?: string;
  bodyText?: string;
  createdAt?: Date;
  latestActivityAt?: Date;
  resolved?: boolean;
}): Promise<ThreadFixture> {
  const id = randomUUID();
  const title = options.title ?? `Test thread ${id.slice(0, 8)}`;
  const bodyText = options.bodyText ?? '';
  const body = {
    type: 'doc',
    content: bodyText
      ? [{ type: 'paragraph', content: [{ type: 'text', text: bodyText }] }]
      : [{ type: 'paragraph' }],
  };
  const at = options.latestActivityAt ?? new Date();
  const resolvedAt = options.resolved ? new Date() : null;
  await asOwner((query) =>
    query(
      `insert into thread (id, channel_id, author_id, title, body, body_text, created_at,
                           latest_activity_at, resolved_at, resolved_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        options.channelId,
        options.authorId,
        title,
        JSON.stringify(body),
        bodyText,
        options.createdAt ?? at,
        at,
        resolvedAt,
        resolvedAt ? options.authorId : null,
      ],
    ),
  );
  return { id, channelId: options.channelId, title };
}

export type ThreadResponseFixture = { id: string; threadId: string; channelId: string };

/**
 * Inserts a Thread Response as the owner, behind row-level security. It doesn't move the
 * Thread's Latest activity; `createdAt` lets a test order Thread Responses without
 * waiting.
 */
export async function insertThreadResponse(options: {
  threadId: string;
  channelId: string;
  authorId: string;
  bodyText?: string;
  createdAt?: Date;
}): Promise<ThreadResponseFixture> {
  const id = randomUUID();
  const bodyText = options.bodyText ?? `Test response ${id.slice(0, 8)}`;
  const body = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: bodyText }] }],
  };
  await asOwner((query) =>
    query(
      `insert into thread_response (id, thread_id, channel_id, author_id, body, body_text, created_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        options.threadId,
        options.channelId,
        options.authorId,
        JSON.stringify(body),
        bodyText,
        options.createdAt ?? new Date(),
      ],
    ),
  );
  return { id, threadId: options.threadId, channelId: options.channelId };
}

/**
 * Inserts a reaction as the owner, behind row-level security, to a Thread or a Thread
 * Response (exactly one of `threadId` and `threadResponseId`). Returns its ID.
 */
export async function insertReaction(options: {
  channelId: string;
  staffId: string;
  threadId?: string;
  threadResponseId?: string;
  emoji?: string;
}): Promise<string> {
  const id = randomUUID();
  await asOwner((query) =>
    query(
      `insert into reaction (id, channel_id, thread_id, thread_response_id, staff_id, emoji)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        options.channelId,
        options.threadId ?? null,
        options.threadResponseId ?? null,
        options.staffId,
        options.emoji ?? '👍',
      ],
    ),
  );
  return id;
}

/**
 * Inserts a Mention as the owner, behind row-level security, in a Thread or a Thread
 * Response (exactly one of `threadId` and `threadResponseId`). Returns its ID.
 */
export async function insertMention(options: {
  channelId: string;
  staffId: string;
  threadId?: string;
  threadResponseId?: string;
}): Promise<string> {
  const id = randomUUID();
  await asOwner((query) =>
    query(
      `insert into mention (id, channel_id, thread_id, thread_response_id, staff_id)
       values ($1, $2, $3, $4, $5)`,
      [
        id,
        options.channelId,
        options.threadId ?? null,
        options.threadResponseId ?? null,
        options.staffId,
      ],
    ),
  );
  return id;
}

/**
 * Inserts an Attachment row as the owner, behind row-level security: pending with no
 * target, or attached to a Thread or a Thread Response in `channelId`. No file is stored.
 * Returns its ID and object key.
 */
export async function insertAttachment(options: {
  uploaderId: string;
  channelId?: string;
  threadId?: string;
  threadResponseId?: string;
  filename?: string;
  contentType?: string;
  objectKey?: string;
}): Promise<{ id: string; objectKey: string }> {
  const id = randomUUID();
  const objectKey = options.objectKey ?? randomUUID();
  await asOwner((query) =>
    query(
      `insert into attachment (id, channel_id, thread_id, thread_response_id, uploader_id,
                               object_key, original_filename, content_type, size_bytes)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 12)`,
      [
        id,
        options.channelId ?? null,
        options.threadId ?? null,
        options.threadResponseId ?? null,
        options.uploaderId,
        objectKey,
        options.filename ?? 'rota.pdf',
        options.contentType ?? 'application/pdf',
      ],
    ),
  );
  return { id, objectKey };
}

/**
 * A checksum of every row of every table in the public schema, read as the owner. Two
 * equal snapshots mean nothing was inserted, updated or deleted in between.
 */
export async function databaseSnapshot(): Promise<Record<string, string>> {
  return asOwner(async (query) => {
    const tables = await query<{ name: string }>(
      `select tablename as name from pg_tables where schemaname = 'public' order by tablename`,
    );
    const snapshot: Record<string, string> = {};
    for (const { name } of tables.rows) {
      const result = await query<{ n: string; sum: string | null }>(
        `select count(*)::text as n, md5(string_agg(t::text, ',' order by t::text)) as sum
           from public.${pg.escapeIdentifier(name)} t`,
      );
      snapshot[name] = `${result.rows[0]?.n}:${result.rows[0]?.sum ?? ''}`;
    }
    return snapshot;
  });
}

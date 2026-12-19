// Every environment variable the server reads. Each has a working local default for the
// Docker stack; production (NODE_ENV=production) must set the ones marked required.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { RolePasswords } from './db/migrate';
import type { SmtpSettings } from './lib/email';
import type { NeonSettings } from './lib/monitoring/neon';
import type { StorageSettings } from './lib/storage/storage';

const envLocal = fileURLToPath(new URL('../../../.env.local', import.meta.url));

/** Loads the repo's gitignored .env.local, if there is one. Shell variables win. */
export function loadEnvLocal(): void {
  if (existsSync(envLocal)) {
    process.loadEnvFile(envLocal);
  }
}

export type ServerConfig = {
  /** ping_app, through the pooler. */
  databaseUrl: string;
  /** ping_system, through the pooler. */
  systemDatabaseUrl: string;
  auth: {
    secret: string;
    baseUrl: string;
    trustedOrigins: string[];
    /**
     * SIGN_IN_CODES=on: every Staff member enters a One-time password after their password
     * (#129). Off by default, and the kill switch: off, sign-in works as before.
     */
    signInCodes: boolean;
  };
  /**
   * Origins this deployment used to have (PING_FORMER_ORIGINS). A link in a body to one of
   * them opens in place, like a link to the current origin.
   */
  formerOrigins: string[];
  /** Which deployment this is (PING_ENVIRONMENT). Staging marks its email and its UI. */
  environment: PingEnvironment;
  /** Error reporting for the server and the SPA. Off when SENTRY_DSN is unset. */
  sentry?: SentrySettings;
  email: EmailSettings;
  /**
   * Object storage for Attachments. Undefined in a deployment whose storage settings
   * aren't set yet: it still boots, and adding an Attachment fails.
   */
  storage?: StorageSettings;
  monitoring: MonitoringSettings;
};

/**
 * Better Stack heartbeats and the quota check's Neon API access (platform.md › Monitoring).
 * Prod only: staging and local send no heartbeats, so every field is empty there.
 */
type MonitoringSettings = {
  heartbeats: {
    pendingUploadSweep?: string;
    fileSweep?: string;
    auditRetentionSweep?: string;
    quotaCheck?: string;
  };
  neon?: NeonSettings;
};

/**
 * How email goes out (platform.md › Email). With no SMTP settings, local development
 * prints each email, and production or staging fail every send into "Email not sent,
 * Resend", so a deploy before the secrets are set still boots.
 */
export type EmailSettings = {
  environment: PingEnvironment;
  /** The sender on every email (EMAIL_FROM): one address, with an optional display name. */
  from: string;
  smtp?: SmtpSettings;
  /** Staging only sends to these addresses, lowercased. */
  allowlist: string[];
  /**
   * Local only (EMAIL_OUTBOX_DIR): each email is also written to this folder as JSON, so the
   * end-to-end tests can read a One-time password or follow a link.
   */
  outboxDir?: string;
};

const PING_ENVIRONMENTS = ['production', 'staging', 'local'] as const;

export type PingEnvironment = (typeof PING_ENVIRONMENTS)[number];

function readEnvironment(env: NodeJS.ProcessEnv, isProduction: boolean): PingEnvironment {
  const name = env.PING_ENVIRONMENT;
  const environment = name ? PING_ENVIRONMENTS.find((known) => known === name) : undefined;
  if (name && !environment) {
    throw new Error('PING_ENVIRONMENT must be production, staging or local');
  }
  if (!environment && isProduction) {
    throw new Error('PING_ENVIRONMENT must be set when NODE_ENV=production');
  }
  return environment ?? 'local';
}

// One address, alone or as `Display Name <address>`. The name may not hold <, >, ", a
// comma or a semicolon, so the header can never turn into two addresses, and no part may
// hold a control character (a line break would add a header).
const SENDER_ADDRESS = String.raw`[^\s\p{Cc}@<>",;]+@[^\s\p{Cc}@<>",;]+`;
const SENDER = new RegExp(
  String.raw`^(?:${SENDER_ADDRESS}|[^\s\p{Cc}<>",;][^\p{Cc}<>",;]* <${SENDER_ADDRESS}>)$`,
  'u',
);

/** The sender when EMAIL_FROM is unset, outside production. */
export const LOCAL_EMAIL_FROM = 'Ping <no-reply@localhost>';

function readSender(from: string): string {
  if (!SENDER.test(from)) {
    throw new Error('EMAIL_FROM must be one address, such as Ping <no-reply@example.com>');
  }
  return from;
}

function readEmail(
  env: NodeJS.ProcessEnv,
  environment: PingEnvironment,
  from: string,
): EmailSettings {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: password } = env;
  const given = [host, user, password].filter(Boolean).length;
  if (given > 0 && given < 3) {
    throw new Error('Set all of SMTP_HOST, SMTP_USER and SMTP_PASSWORD, or none of them');
  }
  const port = Number(env.SMTP_PORT ?? '587');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a port number, such as 587');
  }
  const allowlist = (env.EMAIL_ALLOWLIST ?? '')
    .split(',')
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);

  const outboxDir = env.EMAIL_OUTBOX_DIR;
  if (outboxDir && environment !== 'local') {
    throw new Error('EMAIL_OUTBOX_DIR is for local development and tests only');
  }

  return {
    environment,
    from: readSender(from),
    ...(host && user && password ? { smtp: { host, port, user, password } } : {}),
    allowlist,
    ...(outboxDir ? { outboxDir } : {}),
  };
}

/** PING_FORMER_ORIGINS: comma-separated, each a bare https origin. Empty by default. */
function readFormerOrigins(env: NodeJS.ProcessEnv): string[] {
  const entries = (env.PING_FORMER_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of entries) {
    if (!URL.canParse(entry)) {
      throw new Error('PING_FORMER_ORIGINS must list origins, such as https://ping.example.com');
    }
    const url = new URL(entry);
    // A path, a trailing slash or credentials make the origin differ from the entry.
    if (url.protocol !== 'https:' || url.origin !== entry) {
      throw new Error(
        'PING_FORMER_ORIGINS entries must be bare https origins, such as https://ping.example.com',
      );
    }
  }
  return entries;
}

function readSignInCodes(env: NodeJS.ProcessEnv): boolean {
  const value = env.SIGN_IN_CODES ?? 'off';
  if (value !== 'on' && value !== 'off') throw new Error('SIGN_IN_CODES must be on or off');
  return value === 'on';
}

/** The local MinIO in compose.yaml, and the bucket tests and `pnpm dev` create in it. */
export const LOCAL_STORAGE: StorageSettings = {
  endpoint: 'http://localhost:9000',
  region: 'auto',
  bucket: 'ping-attachments',
  accessKeyId: 'ping',
  secretAccessKey: 'ping-minio-local',
};

/**
 * Object storage (platform.md › Object storage). Set the endpoint, bucket and both keys,
 * or none: production and staging then boot without storage, and local development uses
 * MinIO.
 */
function readStorage(env: NodeJS.ProcessEnv, isProduction: boolean): StorageSettings | undefined {
  const {
    STORAGE_ENDPOINT: endpoint,
    STORAGE_BUCKET: bucket,
    STORAGE_ACCESS_KEY_ID: accessKeyId,
    STORAGE_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  const given = [endpoint, bucket, accessKeyId, secretAccessKey].filter(Boolean).length;
  if (given > 0 && given < 4) {
    throw new Error(
      'Set all of STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY, or none of them',
    );
  }
  if (endpoint && bucket && accessKeyId && secretAccessKey) {
    // Plain http only to this machine: the Playwright suite runs the production server
    // against the local MinIO.
    const { protocol, hostname } = new URL(endpoint);
    if (isProduction && protocol !== 'https:' && hostname !== 'localhost') {
      throw new Error('STORAGE_ENDPOINT must use https when NODE_ENV=production');
    }
    return { endpoint, bucket, accessKeyId, secretAccessKey, region: env.STORAGE_REGION || 'auto' };
  }
  return isProduction ? undefined : LOCAL_STORAGE;
}

/** Each heartbeat's environment variable. */
const HEARTBEAT_VARIABLES = {
  pendingUploadSweep: 'HEARTBEAT_PENDING_UPLOAD_SWEEP_URL',
  fileSweep: 'HEARTBEAT_FILE_SWEEP_URL',
  auditRetentionSweep: 'HEARTBEAT_AUDIT_RETENTION_SWEEP_URL',
  quotaCheck: 'HEARTBEAT_QUOTA_CHECK_URL',
} as const;

/**
 * The heartbeat URLs and Neon API access, read only for PING_ENVIRONMENT=production.
 * Heartbeat URLs set anywhere else are refused, so staging never reports into prod's
 * monitors. NEON_API_KEY and NEON_PROJECT_ID are ignored there instead: neonctl reads the
 * same NEON_API_KEY, so a developer's shell often has it.
 */
function readMonitoring(env: NodeJS.ProcessEnv, environment: PingEnvironment): MonitoringSettings {
  if (environment !== 'production') {
    const set = Object.values(HEARTBEAT_VARIABLES).filter((name) => env[name]);
    if (set.length) {
      throw new Error(`${set.join(', ')}: prod only, because staging sends no heartbeats`);
    }
    return { heartbeats: {} };
  }
  const heartbeats: MonitoringSettings['heartbeats'] = {};
  for (const [job, name] of Object.entries(HEARTBEAT_VARIABLES) as [
    keyof typeof HEARTBEAT_VARIABLES,
    string,
  ][]) {
    const url = env[name];
    if (!url) continue;
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
      throw new Error(`${name} must be an https URL`);
    }
    heartbeats[job] = url;
  }
  const { NEON_API_KEY: apiKey, NEON_PROJECT_ID: projectId } = env;
  if (Boolean(apiKey) !== Boolean(projectId)) {
    throw new Error('Set both NEON_API_KEY and NEON_PROJECT_ID, or neither');
  }
  const backupSchedule = env.NEON_BACKUP_SCHEDULE ?? 'off';
  if (backupSchedule !== 'on' && backupSchedule !== 'off') {
    throw new Error('NEON_BACKUP_SCHEDULE must be on or off');
  }
  return {
    heartbeats,
    ...(apiKey && projectId
      ? { neon: { apiKey, projectId, backupSchedule: backupSchedule === 'on' } }
      : {}),
  };
}

const SENTRY_ENVIRONMENTS = ['production', 'staging'] as const;

/** Where Sentry reports, for the server and the SPA. */
export type SentrySettings = {
  dsn: string;
  environment: (typeof SENTRY_ENVIRONMENTS)[number];
  /** The deployed commit, so Sentry knows which deploy an error first showed up in. */
  release?: string;
};

/** Sentry's EU region (platform.md › Monitoring). A DSN anywhere else is refused. */
const SENTRY_EU_INGEST = '.ingest.de.sentry.io';

const COMMIT_SHA = /^[0-9a-f]{40}$/;

/**
 * The commit the running image was built from. Fly sets FLY_IMAGE_REF on every Machine, and
 * both deploy workflows label the image with the commit (`--image-label <sha>`), so the ref
 * ends in `:<sha>`. Any other ref (a deploy without the label, a digest) and local
 * development, where it is unset, mean no release, never a refusal to boot.
 */
function readRelease(env: NodeJS.ProcessEnv): string | undefined {
  const tag = env.FLY_IMAGE_REF?.split('/').at(-1)?.split(':')[1];
  return tag && COMMIT_SHA.test(tag) ? tag : undefined;
}

function readSentry(env: NodeJS.ProcessEnv): SentrySettings | undefined {
  const dsn = env.SENTRY_DSN;
  if (!dsn) return undefined;
  if (!new URL(dsn).hostname.endsWith(SENTRY_EU_INGEST)) {
    throw new Error(`SENTRY_DSN must point at Sentry's EU region (*${SENTRY_EU_INGEST})`);
  }
  const environment = SENTRY_ENVIRONMENTS.find((name) => name === env.SENTRY_ENVIRONMENT);
  if (!environment) {
    throw new Error('SENTRY_ENVIRONMENT must be production or staging when SENTRY_DSN is set');
  }
  const release = readRelease(env);
  return { dsn, environment, ...(release ? { release } : {}) };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const isProduction = env.NODE_ENV === 'production';
  const required = (name: string, localDefault: string): string => {
    const value = env[name];
    if (value) return value;
    if (isProduction) throw new Error(`${name} must be set when NODE_ENV=production`);
    return localDefault;
  };

  // Locally people open Vite on 5173, even though the server itself runs on SERVER_PORT.
  const baseUrl = required('BETTER_AUTH_URL', 'http://localhost:5173');
  const trustedOrigins = env.BETTER_AUTH_TRUSTED_ORIGINS
    ? env.BETTER_AUTH_TRUSTED_ORIGINS.split(',').map((origin) => origin.trim())
    : isProduction
      ? [baseUrl]
      : [baseUrl, 'http://localhost:5173', 'http://localhost:3000'];

  const environment = readEnvironment(env, isProduction);

  return {
    databaseUrl: required('DATABASE_URL', 'postgres://ping_app:ping_app@localhost:6432/ping'),
    systemDatabaseUrl: required(
      'SYSTEM_DATABASE_URL',
      'postgres://ping_system:ping_system@localhost:6432/ping',
    ),
    auth: {
      secret: required('BETTER_AUTH_SECRET', 'ping-local-dev-secret-not-for-production-use'),
      baseUrl,
      trustedOrigins,
      signInCodes: readSignInCodes(env),
    },
    formerOrigins: readFormerOrigins(env),
    environment,
    sentry: readSentry(env),
    email: readEmail(env, environment, required('EMAIL_FROM', LOCAL_EMAIL_FROM)),
    storage: readStorage(env, isProduction),
    monitoring: readMonitoring(env, environment),
  };
}

/** The owner role, for migrations and the dev seed only. The running app never uses it. */
export function migrationDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.MIGRATION_DATABASE_URL ?? 'postgres://ping:ping@localhost:5432/ping';
}

/** The local role passwords `pnpm db:migrate` sets. Hosted environments set their own. */
export const LOCAL_ROLE_PASSWORDS: RolePasswords = {
  pingApp: 'ping_app',
  pingSystem: 'ping_system',
  pingReader: 'ping_reader',
};

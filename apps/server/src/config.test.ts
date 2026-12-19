import { describe, expect, it } from 'vitest';
import { readConfig } from './config';

const production = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://ping_app:x@db/ping',
  SYSTEM_DATABASE_URL: 'postgres://ping_system:x@db/ping',
  BETTER_AUTH_URL: 'https://ping.bypatrick.app',
  BETTER_AUTH_SECRET: 'a-long-random-secret',
  PING_ENVIRONMENT: 'production',
  EMAIL_FROM: 'Ping <no-reply@ping.bypatrick.app>',
};

describe('readConfig › environment', () => {
  it('is local in development', () => {
    expect(readConfig({}).environment).toBe('local');
  });

  it('reads PING_ENVIRONMENT', () => {
    expect(readConfig({ ...production, PING_ENVIRONMENT: 'staging' }).environment).toBe('staging');
  });

  it('refuses an unknown PING_ENVIRONMENT', () => {
    expect(() => readConfig({ ...production, PING_ENVIRONMENT: 'stage' })).toThrow(
      'PING_ENVIRONMENT',
    );
  });
});

describe('readConfig › email', () => {
  it('needs PING_ENVIRONMENT in production', () => {
    expect(() => readConfig(production)).not.toThrow();
    const { PING_ENVIRONMENT: _, ...withoutEnvironment } = production;
    expect(() => readConfig(withoutEnvironment)).toThrow('PING_ENVIRONMENT');
  });

  it('is local, with no SMTP, in development', () => {
    expect(readConfig({}).email).toEqual({
      environment: 'local',
      from: 'Ping <no-reply@localhost>',
      allowlist: [],
    });
  });

  it('starts without SMTP settings, so a deploy before the secrets are set still boots', () => {
    expect(readConfig(production).email.smtp).toBeUndefined();
  });

  it('reads the SMTP settings and the staging allowlist', () => {
    const config = readConfig({
      ...production,
      PING_ENVIRONMENT: 'staging',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_USER: 'user@smtp-brevo.com',
      SMTP_PASSWORD: 'smtp-key',
      EMAIL_ALLOWLIST: 'a@example.com, B@example.com',
    });
    expect(config.email).toEqual({
      environment: 'staging',
      from: 'Ping <no-reply@ping.bypatrick.app>',
      smtp: {
        host: 'smtp-relay.brevo.com',
        port: 587,
        user: 'user@smtp-brevo.com',
        password: 'smtp-key',
      },
      allowlist: ['a@example.com', 'b@example.com'],
    });
  });

  it('refuses an SMTP_PORT that is not a port number', () => {
    expect(() =>
      readConfig({
        ...production,
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_USER: 'user@smtp-brevo.com',
        SMTP_PASSWORD: 'smtp-key',
        SMTP_PORT: '58 7',
      }),
    ).toThrow('SMTP_PORT');
  });

  it('refuses half an SMTP setup', () => {
    expect(() => readConfig({ ...production, SMTP_HOST: 'smtp-relay.brevo.com' })).toThrow(
      'SMTP_HOST, SMTP_USER and SMTP_PASSWORD',
    );
  });

  it('refuses an unknown PING_ENVIRONMENT', () => {
    expect(() => readConfig({ ...production, PING_ENVIRONMENT: 'prod' })).toThrow(
      'PING_ENVIRONMENT',
    );
  });
});

describe('readConfig › EMAIL_FROM', () => {
  it('reads the sender', () => {
    expect(readConfig(production).email.from).toBe('Ping <no-reply@ping.bypatrick.app>');
  });

  it('is required in production, so a deploy without it fails at boot', () => {
    const { EMAIL_FROM: _, ...withoutSender } = production;
    expect(() => readConfig(withoutSender)).toThrow('EMAIL_FROM must be set');
  });

  it.each([
    'no-reply@ping.sparklanguages.com',
    'Ping <no-reply@ping.sparklanguages.com>',
    'Ping Staging <no-reply@staging.ping.sparklanguages.com>',
  ])('accepts %s', (from) => {
    expect(readConfig({ ...production, EMAIL_FROM: from }).email.from).toBe(from);
  });

  it.each([
    'Ping',
    'Ping <no-reply>',
    'Ping <no-reply@ping.bypatrick.app',
    'no-reply@ping.bypatrick.app, other@example.com',
    'Ping <a@example.com>, Other <b@example.com>',
    'Ping, Inc <no-reply@ping.bypatrick.app>',
    'Ping <no-reply@ping.bypatrick.app>\r\nBcc: x@example.com',
    'Ping\tStaging <no-reply@ping.bypatrick.app>',
    ' <no-reply@ping.bypatrick.app>',
  ])('refuses %j, so a typo fails at boot rather than at the first send', (from) => {
    expect(() => readConfig({ ...production, EMAIL_FROM: from })).toThrow('EMAIL_FROM');
  });
});

describe('readConfig › Sentry', () => {
  it('is off without a DSN, even in production', () => {
    expect(readConfig(production).sentry).toBeUndefined();
  });

  it('reads the DSN and environment', () => {
    const config = readConfig({
      ...production,
      SENTRY_DSN: 'https://abc@o42.ingest.de.sentry.io/7',
      SENTRY_ENVIRONMENT: 'staging',
    });
    expect(config.sentry).toEqual({
      dsn: 'https://abc@o42.ingest.de.sentry.io/7',
      environment: 'staging',
    });
  });

  it('refuses a DSN without an environment, so staging never reports as prod', () => {
    expect(() =>
      readConfig({ ...production, SENTRY_DSN: 'https://abc@o42.ingest.de.sentry.io/7' }),
    ).toThrow('SENTRY_ENVIRONMENT');
  });

  it('refuses an environment other than production or staging', () => {
    expect(() =>
      readConfig({
        ...production,
        SENTRY_DSN: 'https://abc@o42.ingest.de.sentry.io/7',
        SENTRY_ENVIRONMENT: 'prod',
      }),
    ).toThrow('production or staging');
  });

  const withSentry = {
    ...production,
    SENTRY_DSN: 'https://abc@o42.ingest.de.sentry.io/7',
    SENTRY_ENVIRONMENT: 'staging',
  };
  const sha = '1621e95caee043a533da01c7340be1e81e961bb3';

  it('reports the deployed commit as the release, from the image Fly runs', () => {
    const config = readConfig({
      ...withSentry,
      FLY_IMAGE_REF: `registry.fly.io/bypatrick-ping-staging:${sha}`,
    });
    expect(config.sentry?.release).toBe(sha);
  });

  it('has no release locally, where Fly sets no image', () => {
    expect(readConfig(withSentry).sentry).not.toHaveProperty('release');
  });

  it.each([
    [
      'a deploy without --image-label',
      'registry.fly.io/bypatrick-ping:deployment-01H9RK9EYO9PGNBYAKGXSHV0PH',
    ],
    ['an image without a tag', 'registry.fly.io/bypatrick-ping'],
    ['a digest', `registry.fly.io/bypatrick-ping@sha256:${'a'.repeat(64)}`],
  ])('has no release for %s, and still boots', (_, ref) => {
    expect(readConfig({ ...withSentry, FLY_IMAGE_REF: ref }).sentry).not.toHaveProperty('release');
  });

  it('refuses a DSN outside Sentry’s EU region', () => {
    expect(() =>
      readConfig({
        ...production,
        SENTRY_DSN: 'https://abc@o42.ingest.us.sentry.io/7',
        SENTRY_ENVIRONMENT: 'production',
      }),
    ).toThrow('EU');
  });
});

describe('readConfig › storage', () => {
  const r2 = {
    STORAGE_ENDPOINT: 'https://account.eu.r2.cloudflarestorage.com',
    STORAGE_BUCKET: 'ping-prod',
    STORAGE_ACCESS_KEY_ID: 'key',
    STORAGE_SECRET_ACCESS_KEY: 'secret',
  };

  it('uses the local MinIO in development', () => {
    expect(readConfig({}).storage).toEqual({
      endpoint: 'http://localhost:9000',
      region: 'auto',
      bucket: 'ping-attachments',
      accessKeyId: 'ping',
      secretAccessKey: 'ping-minio-local',
    });
  });

  it('starts without storage in production, so a deploy before the secrets are set still boots', () => {
    expect(readConfig(production).storage).toBeUndefined();
  });

  it('reads R2’s settings, with region auto', () => {
    expect(readConfig({ ...production, ...r2 }).storage).toEqual({
      endpoint: r2.STORAGE_ENDPOINT,
      region: 'auto',
      bucket: 'ping-prod',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
    });
  });

  it('refuses half a storage setup', () => {
    expect(() => readConfig({ ...production, STORAGE_BUCKET: 'ping-prod' })).toThrow(
      'STORAGE_ENDPOINT',
    );
  });

  it('refuses a plain-http endpoint in production, except on this machine', () => {
    expect(() =>
      readConfig({ ...production, ...r2, STORAGE_ENDPOINT: 'http://minio.internal:9000' }),
    ).toThrow('https');
    expect(
      readConfig({ ...production, ...r2, STORAGE_ENDPOINT: 'http://localhost:9000' }).storage
        ?.endpoint,
    ).toBe('http://localhost:9000');
  });
});

describe('readConfig › PING_FORMER_ORIGINS', () => {
  it('is empty when unset', () => {
    expect(readConfig(production).formerOrigins).toEqual([]);
    expect(readConfig({}).formerOrigins).toEqual([]);
  });

  it('reads a comma-separated list of origins', () => {
    expect(
      readConfig({
        ...production,
        PING_FORMER_ORIGINS: ' https://ping.bypatrick.app , https://old.example.com,',
      }).formerOrigins,
    ).toEqual(['https://ping.bypatrick.app', 'https://old.example.com']);
  });

  it.each([
    'http://ping.bypatrick.app',
    'https://ping.bypatrick.app/',
    'https://ping.bypatrick.app/channels',
    'https://user@ping.bypatrick.app',
    'ping.bypatrick.app',
    'not an origin',
  ])('refuses %s, which is not a bare https origin', (entry) => {
    expect(() => readConfig({ ...production, PING_FORMER_ORIGINS: entry })).toThrow(
      'PING_FORMER_ORIGINS',
    );
  });
});

describe('readConfig › SIGN_IN_CODES', () => {
  it('is off when unset, so sign-in works as before', () => {
    expect(readConfig(production).auth.signInCodes).toBe(false);
  });

  it('reads on and off', () => {
    expect(readConfig({ ...production, SIGN_IN_CODES: 'on' }).auth.signInCodes).toBe(true);
    expect(readConfig({ ...production, SIGN_IN_CODES: 'off' }).auth.signInCodes).toBe(false);
  });

  it('refuses anything else, rather than guess', () => {
    expect(() => readConfig({ ...production, SIGN_IN_CODES: 'true' })).toThrow('SIGN_IN_CODES');
  });
});

describe('readConfig › EMAIL_OUTBOX_DIR', () => {
  it('writes local email to a folder, for the end-to-end tests', () => {
    expect(readConfig({ EMAIL_OUTBOX_DIR: '/tmp/outbox' }).email.outboxDir).toBe('/tmp/outbox');
  });

  it('is refused outside local, where email holds real One-time passwords', () => {
    expect(() => readConfig({ ...production, EMAIL_OUTBOX_DIR: '/tmp/outbox' })).toThrow(
      'EMAIL_OUTBOX_DIR',
    );
  });
});

describe('readConfig › monitoring', () => {
  const heartbeat = 'https://uptime.betterstack.com/api/v1/heartbeat/abc123';

  it('is empty when unset, so prod boots before the secrets are set', () => {
    expect(readConfig(production).monitoring).toEqual({ heartbeats: {} });
    expect(readConfig({}).monitoring).toEqual({ heartbeats: {} });
  });

  it('reads the heartbeat URLs and Neon access in prod', () => {
    const config = readConfig({
      ...production,
      HEARTBEAT_PENDING_UPLOAD_SWEEP_URL: `${heartbeat}/1`,
      HEARTBEAT_FILE_SWEEP_URL: `${heartbeat}/2`,
      HEARTBEAT_AUDIT_RETENTION_SWEEP_URL: `${heartbeat}/3`,
      HEARTBEAT_QUOTA_CHECK_URL: `${heartbeat}/4`,
      NEON_API_KEY: 'neon-key',
      NEON_PROJECT_ID: 'calm-river-123',
      NEON_BACKUP_SCHEDULE: 'on',
    });
    expect(config.monitoring).toEqual({
      heartbeats: {
        pendingUploadSweep: `${heartbeat}/1`,
        fileSweep: `${heartbeat}/2`,
        auditRetentionSweep: `${heartbeat}/3`,
        quotaCheck: `${heartbeat}/4`,
      },
      neon: { apiKey: 'neon-key', projectId: 'calm-river-123', backupSchedule: true },
    });
  });

  it('leaves the snapshot check off until NEON_BACKUP_SCHEDULE is on', () => {
    const config = readConfig({ ...production, NEON_API_KEY: 'k', NEON_PROJECT_ID: 'p' });
    expect(config.monitoring.neon?.backupSchedule).toBe(false);
    expect(() =>
      readConfig({
        ...production,
        NEON_API_KEY: 'k',
        NEON_PROJECT_ID: 'p',
        NEON_BACKUP_SCHEDULE: 'yes',
      }),
    ).toThrow('NEON_BACKUP_SCHEDULE');
  });

  it('refuses heartbeats and Neon access on staging, which sends no heartbeats', () => {
    const staging = { ...production, PING_ENVIRONMENT: 'staging' };
    expect(() => readConfig({ ...staging, HEARTBEAT_FILE_SWEEP_URL: heartbeat })).toThrow(
      'prod only',
    );
  });

  it('ignores Neon access outside prod, since neonctl reads the same NEON_API_KEY', () => {
    const neon = { NEON_API_KEY: 'neon-key', NEON_PROJECT_ID: 'calm-river-123' };
    expect(readConfig(neon).monitoring).toEqual({ heartbeats: {} });
    expect(readConfig({ ...production, PING_ENVIRONMENT: 'staging', ...neon }).monitoring).toEqual({
      heartbeats: {},
    });
  });

  it('refuses a heartbeat that is not https, and half the Neon settings', () => {
    expect(() =>
      readConfig({ ...production, HEARTBEAT_QUOTA_CHECK_URL: 'http://example.com/hb' }),
    ).toThrow('HEARTBEAT_QUOTA_CHECK_URL must be an https URL');
    expect(() => readConfig({ ...production, NEON_API_KEY: 'neon-key' })).toThrow(
      'NEON_API_KEY and NEON_PROJECT_ID',
    );
  });
});

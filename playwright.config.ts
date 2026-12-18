import { defineConfig, devices } from '@playwright/test';
import { ONE_TIME_PASSWORD_PORT, OUTBOX_DIR } from './e2e/outbox';

// The smoke suite runs against the built app (`pnpm build`, then the production server),
// on its own database, `ping_e2e`, rebuilt and seeded before every run. A second server on
// the same database and build has One-time passwords on (#129), for
// e2e/one-time-password.spec.ts only. Both write their emails to OUTBOX_DIR, which the
// first empties before it starts.
const port = 3100;
const baseURL = `http://localhost:${port}`;
const oneTimePasswordURL = `http://localhost:${ONE_TIME_PASSWORD_PORT}`;

const serverEnv = {
  DATABASE_URL: 'postgres://ping_app:ping_app@localhost:6432/ping_e2e',
  SYSTEM_DATABASE_URL: 'postgres://ping_system:ping_system@localhost:6432/ping_e2e',
  BETTER_AUTH_SECRET: 'playwright-secret-for-the-local-e2e-database-only',
  // Emails are printed, never sent: empty SMTP settings win over any in .env.local.
  PING_ENVIRONMENT: 'local',
  // `pnpm start` runs with NODE_ENV=production, which needs a sender.
  EMAIL_FROM: 'Ping <no-reply@localhost>',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  // Attachments go to the local MinIO; prepare-e2e.ts creates the bucket.
  STORAGE_ENDPOINT: 'http://localhost:9000',
  STORAGE_BUCKET: 'ping-attachments',
  STORAGE_ACCESS_KEY_ID: 'ping',
  STORAGE_SECRET_ACCESS_KEY: 'ping-minio-local',
};

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'laptop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  // Playwright starts these in order, so the second reuses the first's database and build.
  webServer: [
    {
      command: `rm -rf "${OUTBOX_DIR}" && pnpm --filter @ping/server exec tsx src/db/cli/prepare-e2e.ts && pnpm build && pnpm start`,
      url: `${baseURL}/healthz`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        ...serverEnv,
        PORT: String(port),
        BETTER_AUTH_URL: baseURL,
        // Invite and email-change links, for e2e/staff-email.spec.ts.
        EMAIL_OUTBOX_DIR: OUTBOX_DIR,
      },
    },
    {
      command: 'pnpm start',
      url: `${oneTimePasswordURL}/healthz`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...serverEnv,
        PORT: String(ONE_TIME_PASSWORD_PORT),
        BETTER_AUTH_URL: oneTimePasswordURL,
        SIGN_IN_CODES: 'on',
        EMAIL_OUTBOX_DIR: OUTBOX_DIR,
      },
    },
  ],
});

// `pnpm staff:change-email <current-email> <new-email>`: recovery for a Staff member who lost
// access to their inbox, so can't get a One-time password or reset their password (#129, ADR
// 0010). It moves them to the new address, signs them out everywhere and forgets their
// trusted devices, and records an audit event. It sends no email: Patrick confirms the new
// address with them out of band. It never turns One-time passwords off for anyone.
//
// In prod, Patrick runs it on a temporary Machine, like bootstrap-admin:
//
//   fly console --app bypatrick-ping --vm-size shared-cpu-1x --vm-memory 512 --command \
//     "sh -c 'cd /app/apps/server && node --import tsx src/db/cli/change-staff-email.ts <current> <new>'"
import { parseArgs } from 'node:util';
import { changeEmailBody } from '@ping/shared';
import { changeStaffEmail } from '../../auth/queries';
import { loadEnvLocal, readConfig } from '../../config';
import { createDatabase } from '..';

loadEnvLocal();
const { positionals } = parseArgs({ allowPositionals: true, strict: true });
const [currentEmail, rawNewEmail] = positionals;
if (positionals.length !== 2 || !currentEmail || !rawNewEmail) {
  console.error('Usage: pnpm staff:change-email <current-email> <new-email>');
  process.exit(2);
}
// The same rules as changing your own email: trimmed, valid, stored lowercased.
const parsed = changeEmailBody.safeParse({ email: rawNewEmail });
if (!parsed.success) {
  console.error(`The new email isn't valid: ${parsed.error.issues[0]?.message ?? ''}`);
  process.exit(2);
}

const database = createDatabase(readConfig().databaseUrl);
try {
  const result = await changeStaffEmail(database.authDb, {
    currentEmail,
    newEmail: parsed.data.email,
  });
  if (result.changed) {
    console.log(
      'Email changed. They are signed out everywhere and every trusted device is forgotten. No email was sent: tell them yourself.',
    );
  } else {
    console.error(
      result.reason === 'unknown-email'
        ? 'No Staff member has that current email.'
        : 'A Staff member (Active, Invited or Deactivated) already uses the new email.',
    );
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await database.close();
}

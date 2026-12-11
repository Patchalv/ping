// `pnpm thread:read <thread link or id>`: prints one Thread and its Thread Responses as
// markdown, so a Claude session can read a Thread Patrick links. It connects as the
// read-only ping_reader role and acts as the Staff member in READER_STAFF_ID, so it shows
// only what that Staff member can see. See
// docs/superpowers/specs/2026-12-11-thread-reader-design.md.
import { parseArgs } from 'node:util';
import { loadEnvLocal } from '../../config';
import { formatTranscript, parseThreadReference, readThread } from '../thread-reader';

loadEnvLocal();
const { positionals } = parseArgs({ allowPositionals: true, strict: true });
const [reference] = positionals;
if (positionals.length !== 1 || !reference) {
  console.error('Usage: pnpm thread:read <thread link or id>');
  process.exit(2);
}
const databaseUrl = process.env.READER_DATABASE_URL;
const staffId = process.env.READER_STAFF_ID;
if (!databaseUrl || !staffId) {
  console.error(
    'READER_DATABASE_URL and READER_STAFF_ID must be set in .env.local (see .env.example)',
  );
  process.exit(1);
}
try {
  const transcript = await readThread(databaseUrl, staffId, parseThreadReference(reference));
  if (!transcript) {
    console.error('Thread not found or not visible to you');
    process.exit(1);
  }
  console.log(formatTranscript(transcript));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

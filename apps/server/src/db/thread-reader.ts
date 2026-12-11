// Reads one Thread and its Thread Responses as Patrick would see them, for the
// `pnpm thread:read` CLI (Patchalv/ping#118).
// It connects as ping_reader, which has SELECT only, and sets app.staff_id in a READ ONLY
// transaction, so row-level security shows exactly what that Staff member can see.
import { renderBodyMarkdown, richTextDoc } from '@ping/shared';
import pg from 'pg';

type TranscriptAttachment = { filename: string; removed: boolean };
export type TranscriptMessage = {
  authorName: string | null; // null only for a System thread
  createdAt: Date;
  editedAt: Date | null;
  deleted: boolean;
  body: unknown; // raw ProseMirror JSON, null when deleted
  bodyText: string | null;
  attachments: TranscriptAttachment[];
};
export type ThreadTranscript = {
  channelName: string;
  title: string;
  resolvedAt: Date | null;
  opening: TranscriptMessage;
  responses: TranscriptMessage[]; // oldest first
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const BARE_ID = new RegExp(`^${UUID}$`, 'i');
const THREAD_PATH = new RegExp(`/threads/(${UUID})(?:/|$)`, 'i');

/** The Thread id from a Thread link (any host, with or without ?response=) or a bare id. */
export function parseThreadReference(input: string): string {
  const trimmed = input.trim();
  if (BARE_ID.test(trimmed)) return trimmed.toLowerCase();
  let pathname = '';
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    // not a URL
  }
  const match = THREAD_PATH.exec(pathname);
  if (!match?.[1]) throw new Error(`Not a Thread link or id: ${input}`);
  return match[1].toLowerCase();
}

type ThreadRow = {
  channel_name: string;
  title: string;
  resolved_at: Date | null;
  created_at: Date;
  edited_at: Date | null;
  body: unknown;
  body_text: string;
  author_name: string | null;
};
type ResponseRow = {
  id: string;
  created_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  body: unknown;
  body_text: string | null;
  author_name: string;
};
type AttachmentRow = {
  thread_response_id: string | null;
  original_filename: string;
  removed_at: Date | null;
};

/** The Thread as `staffId` sees it, or null when it doesn't exist or isn't visible to them. */
export async function readThread(
  databaseUrl: string,
  staffId: string,
  threadId: string,
): Promise<ThreadTranscript | null> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('begin read only');
    await client.query(`select set_config('app.staff_id', $1, true)`, [staffId]);
    const { rows: active } = await client.query<{ active: boolean }>(
      'select public.current_staff_is_active() as active',
    );
    if (!active[0]?.active) {
      throw new Error('READER_STAFF_ID is not an active Staff member in this database');
    }
    const threads = await client.query<ThreadRow>(
      `select c.name as channel_name, t.title, t.resolved_at, t.created_at, t.edited_at,
              t.body, t.body_text, u.name as author_name
         from thread t
         join channel c on c.id = t.channel_id
         left join "user" u on u.id = t.author_id
        where t.id = $1`,
      [threadId],
    );
    const row = threads.rows[0];
    if (!row) {
      await client.query('rollback');
      return null;
    }
    const responses = await client.query<ResponseRow>(
      `select r.id, r.created_at, r.edited_at, r.deleted_at, r.body, r.body_text,
              u.name as author_name
         from thread_response r
         join "user" u on u.id = r.author_id
        where r.thread_id = $1
        order by r.created_at, r.id`,
      [threadId],
    );
    const attachments = await client.query<AttachmentRow>(
      `select thread_response_id, original_filename, removed_at
         from attachment
        where thread_id = $1 or thread_response_id = any($2::uuid[])
        order by created_at, id`,
      [threadId, responses.rows.map((r) => r.id)],
    );
    await client.query('commit');

    const forResponse = (id: string | null): TranscriptAttachment[] =>
      attachments.rows
        .filter((a) => a.thread_response_id === id)
        .map((a) => ({ filename: a.original_filename, removed: a.removed_at !== null }));
    return {
      channelName: row.channel_name,
      title: row.title,
      resolvedAt: row.resolved_at,
      opening: {
        authorName: row.author_name,
        createdAt: row.created_at,
        editedAt: row.edited_at,
        deleted: false,
        body: row.body,
        bodyText: row.body_text,
        attachments: forResponse(null),
      },
      responses: responses.rows.map((r) => ({
        authorName: r.author_name,
        createdAt: r.created_at,
        editedAt: r.edited_at,
        deleted: r.deleted_at !== null,
        body: r.body,
        bodyText: r.body_text,
        attachments: forResponse(r.id),
      })),
    };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

function renderBody(message: TranscriptMessage): string {
  if (message.deleted) return '_Thread Response deleted_';
  const parsed = richTextDoc.safeParse(message.body);
  return parsed.success ? renderBodyMarkdown(parsed.data) : (message.bodyText ?? '');
}

function attachmentsLine(message: TranscriptMessage): string {
  if (message.deleted || message.attachments.length === 0) return '';
  const names = message.attachments.map((a) =>
    a.removed ? `${a.filename} (removed)` : a.filename,
  );
  return `\n\nAttachments: ${names.join(', ')}`;
}

/** The Thread as markdown. Times are shown in `timeZone` (Patrick's, Europe/Madrid, by default). */
export function formatTranscript(transcript: ThreadTranscript, timeZone = 'Europe/Madrid'): string {
  const format = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  });
  const { opening } = transcript;
  const state = transcript.resolvedAt ? `Resolved ${format.format(transcript.resolvedAt)}` : 'Open';
  const openingEdited = opening.editedAt ? ` · edited ${format.format(opening.editedAt)}` : '';
  let out =
    `# ${transcript.title}\n\n` +
    `Channel: ${transcript.channelName} · Started by ${opening.authorName ?? 'System'}, ` +
    `${format.format(opening.createdAt)} · ${state}${openingEdited}\n\n` +
    renderBody(opening) +
    attachmentsLine(opening);
  for (const response of transcript.responses) {
    const edited = response.editedAt ? ` (edited ${format.format(response.editedAt)})` : '';
    out +=
      `\n\n---\n\n## ${response.authorName} · ${format.format(response.createdAt)}${edited}\n\n` +
      renderBody(response) +
      attachmentsLine(response);
  }
  return out;
}

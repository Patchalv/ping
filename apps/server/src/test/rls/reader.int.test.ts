// RLS suite: ping_reader, as the read-only role with raw SQL and no server code.
//
// The Thread reader CLI connects as ping_reader with app.staff_id set to one Staff member,
// and sees what that Staff member would see in Ping: the same visibility rules as ping_app,
// on SELECT only. It reads Staff names but not emails, and nothing outside the six tables.
import { describe, expect, it } from 'vitest';
import {
  asPingReader,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertThread,
  insertThreadResponse,
  type Query,
} from '../../db/test-support';

const idsOf = async (query: Query, table: string, ids: string[]) =>
  (await query<{ id: string }>(`select id from ${table} where id = any($1)`, [ids])).rows
    .map((r) => r.id)
    .sort();

/** A Channel of the given kind with a Thread, a Thread Response and an Attachment in it. */
async function channelWithContent(visibility: 'public' | 'private', memberIds: string[] = []) {
  const author = await createStaffMember();
  const channel = await insertChannel({
    visibility,
    members: [
      { staffId: author.id, channelAdmin: true },
      ...memberIds.map((staffId) => ({ staffId })),
    ],
  });
  const thread = await insertThread({ channelId: channel.id, authorId: author.id });
  const response = await insertThreadResponse({
    threadId: thread.id,
    channelId: channel.id,
    authorId: author.id,
  });
  const attachment = await insertAttachment({
    uploaderId: author.id,
    channelId: channel.id,
    threadId: thread.id,
  });
  return { author, channel, thread, response, attachment };
}

describe('ping_reader SELECT', () => {
  it('reads a Public channel’s Thread, Thread Responses and Attachments as a non-member', async () => {
    const reader = await createStaffMember();
    const { thread, response, attachment } = await channelWithContent('public');
    await asPingReader(reader.id, async (query) => {
      expect(await idsOf(query, 'thread', [thread.id])).toEqual([thread.id]);
      expect(await idsOf(query, 'thread_response', [response.id])).toEqual([response.id]);
      expect(await idsOf(query, 'attachment', [attachment.id])).toEqual([attachment.id]);
    });
  });

  it('reads a Private channel’s Thread only as a member', async () => {
    const member = await createStaffMember();
    const outsider = await createStaffMember();
    const { thread, response, attachment } = await channelWithContent('private', [member.id]);
    await asPingReader(member.id, async (query) => {
      expect(await idsOf(query, 'thread', [thread.id])).toEqual([thread.id]);
    });
    await asPingReader(outsider.id, async (query) => {
      expect(await idsOf(query, 'thread', [thread.id])).toEqual([]);
      expect(await idsOf(query, 'thread_response', [response.id])).toEqual([]);
      expect(await idsOf(query, 'attachment', [attachment.id])).toEqual([]);
    });
  });

  it('reads a Public channel’s members and its own Staff member row as a member', async () => {
    const member = await createStaffMember();
    const { author, channel } = await channelWithContent('public', [member.id]);
    await asPingReader(member.id, async (query) => {
      const members = await query<{ staff_id: string }>(
        'select staff_id from channel_member where channel_id = $1',
        [channel.id],
      );
      expect(members.rows.map((r) => r.staff_id).sort()).toEqual([author.id, member.id].sort());
      const self = await query('select id from staff_member where id = $1', [member.id]);
      expect(self.rows).toEqual([{ id: member.id }]);
    });
  });

  it('sees nothing when app.staff_id is unset', async () => {
    const { channel } = await channelWithContent('public');
    await asPingReader(null, async (query) => {
      for (const table of ['thread', 'thread_response', 'channel', 'attachment']) {
        expect((await query(`select 1 from ${table}`)).rows).toEqual([]);
      }
      expect((await query('select 1 from channel where id = $1', [channel.id])).rows).toEqual([]);
    });
  });

  it('sees nothing as a Deactivated Staff member', async () => {
    const deactivated = await createStaffMember({ deactivated: true });
    const { channel } = await channelWithContent('public');
    await asPingReader(deactivated.id, async (query) => {
      for (const table of ['thread', 'thread_response', 'channel', 'attachment']) {
        expect((await query(`select 1 from ${table}`)).rows).toEqual([]);
      }
      expect((await query('select 1 from channel where id = $1', [channel.id])).rows).toEqual([]);
    });
  });

  it('reads Staff names but not emails', async () => {
    const reader = await createStaffMember();
    const other = await createStaffMember();
    await asPingReader(reader.id, async (query) => {
      const { rows } = await query<{ name: string }>('select id, name from "user" where id = $1', [
        other.id,
      ]);
      expect(rows.map((r) => r.name)).toEqual([other.name]);
    });
    await expect(
      asPingReader(reader.id, (query) => query('select email from "user"')),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('ping_reader grants', () => {
  it.each([
    'session',
    'account',
    'verification',
    'staff_invite',
    'ping',
    'saved_thread',
    'mute',
    'audit_event',
  ])('cannot read %s', async (table) => {
    const reader = await createStaffMember();
    await expect(
      asPingReader(reader.id, (query) => query(`select 1 from ${table} limit 1`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('cannot write to any table it reads', async () => {
    const reader = await createStaffMember();
    await channelWithContent('public', [reader.id]);
    const tables = [
      'channel',
      'channel_member',
      'thread',
      'thread_response',
      'staff_member',
      'attachment',
      '"user"',
    ];
    for (const table of tables) {
      for (const sql of [
        `insert into ${table} default values`,
        `update ${table} set ${table === 'channel_member' ? 'channel_id' : 'id'} = ${table === 'channel_member' ? 'channel_id' : 'id'}`,
        `delete from ${table}`,
      ]) {
        await expect(asPingReader(reader.id, (query) => query(sql))).rejects.toThrow(
          /permission denied/,
        );
      }
    }
  });

  it('cannot update a Staff name', async () => {
    const reader = await createStaffMember();
    await expect(
      asPingReader(reader.id, (query) => query('update "user" set name = name')),
    ).rejects.toThrow(/permission denied/);
  });

  it('opens sessions read-only by default', async () => {
    const reader = await createStaffMember();
    await asPingReader(reader.id, async (query) => {
      const { rows } = await query<{ default_transaction_read_only: string }>(
        'show default_transaction_read_only',
      );
      expect(rows[0]?.default_transaction_read_only).toBe('on');
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  asOwner,
  createStaffMember,
  insertAttachment,
  insertChannel,
  insertThread,
  insertThreadResponse,
  testUrls,
} from './test-support';
import { readThread } from './thread-reader';

describe('readThread', () => {
  it('reads a Thread with its Thread Responses, oldest first, and Attachments', async () => {
    const author = await createStaffMember({ name: 'Ana Author' });
    const other = await createStaffMember({ name: 'Ben Other' });
    const reader = await createStaffMember();
    const channel = await insertChannel({
      name: 'Ops room',
      members: [{ staffId: author.id, channelAdmin: true }],
    });
    const thread = await insertThread({
      channelId: channel.id,
      authorId: author.id,
      title: 'Rota',
      bodyText: 'Opening',
    });
    const t0 = Date.now();
    const second = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: other.id,
      bodyText: 'second',
      createdAt: new Date(t0 + 2000),
    });
    const first = await insertThreadResponse({
      threadId: thread.id,
      channelId: channel.id,
      authorId: author.id,
      bodyText: 'first',
      createdAt: new Date(t0 + 1000),
    });
    await asOwner((query) =>
      query(
        `update thread_response set body = null, body_text = null, deleted_at = now(), deleted_by = $2 where id = $1`,
        [second.id, author.id],
      ),
    );
    await insertAttachment({
      uploaderId: author.id,
      channelId: channel.id,
      threadId: thread.id,
      filename: 'open.png',
    });
    const gone = await insertAttachment({
      uploaderId: author.id,
      channelId: channel.id,
      threadResponseId: first.id,
      filename: 'gone.pdf',
    });
    await asOwner((query) =>
      query(`update attachment set removed_at = now(), removed_by = $2 where id = $1`, [
        gone.id,
        author.id,
      ]),
    );

    const result = await readThread(testUrls().reader, reader.id, thread.id);

    expect(result).not.toBeNull();
    expect(result?.channelName).toBe('Ops room');
    expect(result?.title).toBe('Rota');
    expect(result?.opening.authorName).toBe('Ana Author');
    expect(result?.opening.bodyText).toBe('Opening');
    expect(result?.opening.attachments).toEqual([{ filename: 'open.png', removed: false }]);
    expect(result?.responses.map((r) => r.authorName)).toEqual(['Ana Author', 'Ben Other']);
    expect(result?.responses.map((r) => r.deleted)).toEqual([false, true]);
    expect(result?.responses[1]?.body).toBeNull();
    expect(result?.responses[0]?.attachments).toEqual([{ filename: 'gone.pdf', removed: true }]);
  });

  it('returns null for a Private channel’s Thread when the reader is not a member', async () => {
    const author = await createStaffMember();
    const outsider = await createStaffMember();
    const channel = await insertChannel({
      visibility: 'private',
      members: [{ staffId: author.id, channelAdmin: true }],
    });
    const thread = await insertThread({ channelId: channel.id, authorId: author.id });
    expect(await readThread(testUrls().reader, outsider.id, thread.id)).toBeNull();
    expect(await readThread(testUrls().reader, author.id, thread.id)).not.toBeNull();
  });

  it('returns null for an id that does not exist', async () => {
    const reader = await createStaffMember();
    expect(
      await readThread(testUrls().reader, reader.id, '00000000-0000-4000-8000-000000000000'),
    ).toBeNull();
  });

  it('fails when READER_STAFF_ID is not an active Staff member', async () => {
    const author = await createStaffMember();
    const deactivated = await createStaffMember({ deactivated: true });
    const channel = await insertChannel({ members: [{ staffId: author.id, channelAdmin: true }] });
    const thread = await insertThread({ channelId: channel.id, authorId: author.id });
    await expect(readThread(testUrls().reader, deactivated.id, thread.id)).rejects.toThrow(
      'READER_STAFF_ID is not an active Staff member in this database',
    );
  });

  it('shows the name of a since-Deactivated author', async () => {
    const author = await createStaffMember({ name: 'Gone Person' });
    const reader = await createStaffMember();
    const channel = await insertChannel({ members: [{ staffId: author.id, channelAdmin: true }] });
    const thread = await insertThread({ channelId: channel.id, authorId: author.id });
    const admin = await createStaffMember({ role: 'admin' });
    await asOwner((query) =>
      query(`update staff_member set deactivated_at = now(), deactivated_by = $2 where id = $1`, [
        author.id,
        admin.id,
      ]),
    );
    const result = await readThread(testUrls().reader, reader.id, thread.id);
    expect(result?.opening.authorName).toBe('Gone Person');
  });
});

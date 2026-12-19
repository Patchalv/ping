// The storage module against the local MinIO, which stands in for R2.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LOCAL_STORAGE } from '../../config';
import { createStorage, ensureLocalBucket, SIGNED_LINK_SECONDS } from './storage';

const storage = createStorage(LOCAL_STORAGE);

describe('storage', () => {
  it('stores a file and serves it through a signed link that expires in under 5 minutes', async () => {
    const key = randomUUID();
    const content = new TextEncoder().encode('name,room\nMarta,2\n');
    await storage.put(key, content, {
      filename: 'Horari d’estiu.csv',
      contentType: 'text/csv',
      inline: false,
    });

    const link = new URL(
      await storage.signedDownloadUrl(key, {
        filename: 'Horari d’estiu.csv',
        contentType: 'text/csv',
        inline: false,
      }),
    );
    expect(Number(link.searchParams.get('X-Amz-Expires'))).toBe(SIGNED_LINK_SECONDS);
    expect(SIGNED_LINK_SECONDS).toBeLessThan(5 * 60);
    // The key is the random UUID; the filename never appears in the path.
    expect(link.pathname).toBe(`/${LOCAL_STORAGE.bucket}/${key}`);

    const response = await fetch(link);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv');
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="Horari d_estiu.csv"; filename*=UTF-8''Horari%20d%E2%80%99estiu.csv`,
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
  });

  it('refuses the object without a signature, or with a tampered one', async () => {
    const key = randomUUID();
    await storage.put(key, new Uint8Array([1, 2, 3]), {
      filename: 'rota.pdf',
      contentType: 'application/pdf',
      inline: false,
    });
    const link = new URL(
      await storage.signedDownloadUrl(key, {
        filename: 'rota.pdf',
        contentType: 'application/pdf',
        inline: false,
      }),
    );

    const unsigned = new URL(link.pathname, link.origin);
    expect((await fetch(unsigned)).status).toBe(403);

    const tampered = new URL(link);
    tampered.searchParams.set('response-content-type', 'text/html');
    expect((await fetch(tampered)).status).toBe(403);
  });

  it('deletes a file for real, and deleting it again still succeeds', async () => {
    const key = randomUUID();
    const delivery = { filename: 'rota.pdf', contentType: 'application/pdf', inline: false };
    await storage.put(key, new Uint8Array([1, 2, 3]), delivery);
    await storage.delete(key);
    expect((await fetch(await storage.signedDownloadUrl(key, delivery))).status).toBe(404);
    await expect(storage.delete(key)).resolves.toBeUndefined();
  });

  it('totals the bucket’s bytes across pages, for the quota check', async () => {
    // A bucket of its own, since other tests add and delete files in the shared one.
    const settings = { ...LOCAL_STORAGE, bucket: `quota-${randomUUID()}` };
    await ensureLocalBucket(settings);
    const own = createStorage(settings);
    expect(await own.totalBytes()).toBe(0);

    const delivery = { filename: 'rota.pdf', contentType: 'application/pdf', inline: false };
    for (const size of [3, 5, 7]) await own.put(randomUUID(), new Uint8Array(size), delivery);
    expect(await own.totalBytes()).toBe(15);
    expect(await own.totalBytes({ pageSize: 2 })).toBe(15);
  });
});

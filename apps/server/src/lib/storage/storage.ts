// Object storage for Attachments (platform.md › Object storage): Cloudflare R2 in staging
// and prod, MinIO locally and in CI. A thin wrapper around an S3 signing client, with
// path-style URLs so the same code talks to both. Object keys are random UUIDs; the
// original filename lives only in Postgres and reaches the browser only through the
// signed link's Content-Disposition.
import { AwsClient } from 'aws4fetch';

export type StorageSettings = {
  /** The S3 endpoint, e.g. https://<account_id>.eu.r2.cloudflarestorage.com. */
  endpoint: string;
  /** `auto` for R2. */
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

/** How long a signed download link lives: under 5 minutes (product.md › Attachments). */
export const SIGNED_LINK_SECONDS = 4 * 60;

/** What a download is served as. Images open in the browser; other files download. */
export type Delivery = { filename: string; contentType: string; inline: boolean };

export type Storage = {
  /** The storage origin, which the CSP allows images from. */
  origin: string;
  /**
   * Stores a file with the type and Content-Disposition it's served with, so it downloads
   * safely even where a signed link's overrides were ignored.
   */
  put(objectKey: string, content: Uint8Array, delivery: Delivery): Promise<void>;
  /** A GET link that expires in SIGNED_LINK_SECONDS and serves the file as `delivery`. */
  signedDownloadUrl(objectKey: string, delivery: Delivery): Promise<string>;
  /** Deletes a file for real. A file that's already gone counts as deleted. */
  delete(objectKey: string): Promise<void>;
  /**
   * The bucket's total size in bytes, for the nightly quota check. Reads `pageSize`
   * objects a request (S3's maximum, 1,000, by default).
   */
  totalBytes(options?: { pageSize?: number }): Promise<number>;
};

/** Undoes the five XML entities S3 escapes in a continuation token. */
const unescapeXml = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

/**
 * The Content-Disposition a download is served with: `attachment`, or `inline` for images,
 * with the original filename in an ASCII fallback and in UTF-8 (RFC 6266).
 */
export function contentDisposition({ filename, inline }: Omit<Delivery, 'contentType'>): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function createStorage(settings: StorageSettings): Storage {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    service: 's3',
    region: settings.region,
    retries: 2,
  });
  const base = settings.endpoint.replace(/\/+$/, '');
  const objectUrl = (objectKey: string) =>
    new URL(`${base}/${encodeURIComponent(settings.bucket)}/${encodeURIComponent(objectKey)}`);

  return {
    origin: new URL(base).origin,

    async put(objectKey, content, delivery) {
      const response = await client.fetch(objectUrl(objectKey), {
        method: 'PUT',
        body: content,
        headers: {
          'Content-Type': delivery.contentType,
          'Content-Disposition': contentDisposition(delivery),
          'Content-Length': String(content.length),
        },
      });
      if (!response.ok) {
        throw new Error(
          `Storing an Attachment failed: ${response.status} ${await response.text()}`,
        );
      }
    },

    async signedDownloadUrl(objectKey, delivery) {
      const url = objectUrl(objectKey);
      url.searchParams.set('X-Amz-Expires', String(SIGNED_LINK_SECONDS));
      // The stored type is the one the server detected; pinning it here keeps the browser
      // from being told anything else.
      url.searchParams.set('response-content-type', delivery.contentType);
      url.searchParams.set('response-content-disposition', contentDisposition(delivery));
      const signed = await client.sign(url, { method: 'GET', aws: { signQuery: true } });
      return signed.url;
    },

    async delete(objectKey) {
      // S3 answers 204 whether or not the object existed, so a retry is safe.
      const response = await client.fetch(objectUrl(objectKey), { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        throw new Error(
          `Deleting an Attachment's file failed: ${response.status} ${await response.text()}`,
        );
      }
    },

    async totalBytes({ pageSize = 1000 } = {}) {
      // ListObjectsV2, a page of up to 1,000 objects at a time. A few requests a night at
      // Ping's size, well inside R2's free operations.
      let total = 0;
      let token: string | undefined;
      do {
        const url = new URL(`${base}/${encodeURIComponent(settings.bucket)}`);
        url.searchParams.set('list-type', '2');
        url.searchParams.set('max-keys', String(pageSize));
        if (token) url.searchParams.set('continuation-token', token);
        const response = await client.fetch(url, { method: 'GET' });
        const body = await response.text();
        if (!response.ok) {
          throw new Error(`Listing the bucket failed: ${response.status} ${body}`);
        }
        for (const [, size] of body.matchAll(/<Size>(\d+)<\/Size>/g)) total += Number(size);
        const next = /<IsTruncated>true<\/IsTruncated>/.test(body)
          ? /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(body)?.[1]
          : undefined;
        token = next && unescapeXml(next);
      } while (token);
      return total;
    },
  };
}

/**
 * Creates the bucket if it's missing. Only for MinIO in local development, tests and CI:
 * the deployed tokens are scoped to a bucket that already exists.
 */
export async function ensureLocalBucket(settings: StorageSettings): Promise<void> {
  const client = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    service: 's3',
    region: settings.region,
  });
  const url = `${settings.endpoint.replace(/\/+$/, '')}/${encodeURIComponent(settings.bucket)}`;
  const response = await client.fetch(url, { method: 'PUT' });
  if (response.ok) return;
  const body = await response.text();
  if (body.includes('BucketAlreadyOwnedByYou') || body.includes('BucketAlreadyExists')) return;
  throw new Error(`Creating the local bucket failed: ${response.status} ${body}`);
}

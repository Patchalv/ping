/** What a Thread link names: a Thread, and for a Thread Response link, one of its Thread Responses. */
export type ThreadLinkIds = { channelId: string; threadId: string; responseId?: string };

/**
 * A Thread link, or a Thread Response link when `responseId` is given: the absolute URL
 * Copy link puts on the clipboard. Absolute, because the rich-text allowlist refuses
 * relative links, so a pasted link must carry its origin.
 */
export function threadLink(origin: string, ids: ThreadLinkIds): string {
  const url = new URL(`/channels/${ids.channelId}/threads/${ids.threadId}`, origin);
  if (ids.responseId) url.searchParams.set('response', ids.responseId);
  return url.href;
}

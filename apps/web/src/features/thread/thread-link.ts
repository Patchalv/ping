/**
 * A Thread link, or a Thread Response link when `responseId` is given: the absolute URL
 * Copy link puts on the clipboard. Absolute, because the rich-text allowlist refuses
 * relative links, so a pasted link must carry its origin.
 */
export function threadLink(
  origin: string,
  ids: { channelId: string; threadId: string; responseId?: string },
): string {
  const url = new URL(`/channels/${ids.channelId}/threads/${ids.threadId}`, origin);
  if (ids.responseId) url.searchParams.set('response', ids.responseId);
  return url.href;
}

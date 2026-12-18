import type { AnyRouter } from '@tanstack/react-router';
import { meta } from '#/lib/meta';

/**
 * The in-app path a link in a body points to, or null when the browser should open it
 * as usual (in a new tab). A link is in-app only when it is on one of `origins` (scheme,
 * host and port) and the app has a route for its path, so a staging link opened in
 * production, an external site or a same-origin API path still opens in a new tab.
 * `origins` is this page's own origin plus the ones this deployment used to have, so a
 * link saved before a move of host still opens in place.
 */
export function inAppPath(
  href: string,
  origins: readonly string[],
  isAppPath: (pathname: string) => boolean,
): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!origins.includes(url.origin) || !isAppPath(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * This page's origin, then the former origins the server lists in a meta tag
 * (PING_FORMER_ORIGINS). The server checks each is a bare https origin, so none holds a
 * comma and a plain split is safe.
 */
export function appOrigins(): string[] {
  const former = meta('ping-former-origins')?.split(',') ?? [];
  return [window.location.origin, ...former];
}

/**
 * Whether the app has a route for `pathname`, so a link to it can open in place. Matches
 * the path's shape only: a Channel path with a bad ID is still an app path, and opens the
 * not-found page.
 */
export function isAppPath(router: Pick<AnyRouter, 'getMatchedRoutes'>, pathname: string) {
  const [, , foundRoute] = router.getMatchedRoutes(pathname);
  return foundRoute !== undefined;
}

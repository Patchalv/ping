import type { AnyRouter } from '@tanstack/react-router';

/**
 * The in-app path a link in a body points to, or null when the browser should open it
 * as usual (in a new tab). A link is in-app only when it is on this page's own origin
 * (scheme, host and port) and the app has a route for its path, so a staging link opened
 * in production, an external site or a same-origin API path still opens in a new tab.
 */
export function inAppPath(
  href: string,
  origin: string,
  isAppPath: (pathname: string) => boolean,
): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== origin || !isAppPath(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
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

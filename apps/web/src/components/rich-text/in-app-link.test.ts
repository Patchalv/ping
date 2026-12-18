import { describe, expect, it } from 'vitest';
import { inAppPath } from './in-app-link';

const origin = 'https://ping.sparklanguages.com';
const formerOrigin = 'https://ping.bypatrick.app';
/** This page's origin first, then the origins this deployment used to have. */
const origins = [origin, formerOrigin];
const thread =
  '/channels/8e62f32f-d3b7-4f4d-86bd-b26c496b26b5/threads/3e07f4c5-0c72-4a1a-89e3-e2478c0cd34c';
/** Every path is a known route, so these tests check the origin rule alone. */
const anyPath = () => true;

describe('inAppPath', () => {
  it('reads a same-origin link as its path, search and hash', () => {
    expect(inAppPath(`${origin}${thread}?response=abc#x`, origins, anyPath)).toBe(
      `${thread}?response=abc#x`,
    );
  });

  it("reads a link on one of this deployment's former origins as its path", () => {
    expect(inAppPath(`${formerOrigin}${thread}?response=abc#x`, origins, anyPath)).toBe(
      `${thread}?response=abc#x`,
    );
  });

  it("leaves a link to another deployment's origin alone", () => {
    expect(
      inAppPath(`https://staging.ping.sparklanguages.com${thread}`, origins, anyPath),
    ).toBeNull();
  });

  it('leaves an external site alone', () => {
    expect(inAppPath('https://example.com/channels', origins, anyPath)).toBeNull();
  });

  it('leaves the same host on another scheme or port alone', () => {
    expect(inAppPath(`http://ping.bypatrick.app${thread}`, origins, anyPath)).toBeNull();
    expect(inAppPath(`https://ping.bypatrick.app:8443${thread}`, origins, anyPath)).toBeNull();
  });

  it('leaves a mailto link alone', () => {
    expect(inAppPath('mailto:jordi.puig@example.com', origins, anyPath)).toBeNull();
  });

  it('leaves a path the app has no route for alone, on the current or a former origin', () => {
    const appPaths = (pathname: string) => pathname !== '/api/attachments/1';
    expect(inAppPath(`${origin}/api/attachments/1`, origins, appPaths)).toBeNull();
    expect(inAppPath(`${formerOrigin}/api/attachments/1`, origins, appPaths)).toBeNull();
  });

  it('leaves an unparseable href alone', () => {
    expect(inAppPath('not a url', origins, anyPath)).toBeNull();
  });
});

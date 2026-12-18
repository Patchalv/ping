import { describe, expect, it } from 'vitest';
import { inAppPath } from './in-app-link';

const origin = 'https://ping.sparklanguages.com';
const thread =
  '/channels/8e62f32f-d3b7-4f4d-86bd-b26c496b26b5/threads/3e07f4c5-0c72-4a1a-89e3-e2478c0cd34c';
/** Every path is a known route, so these tests check the origin rule alone. */
const anyPath = () => true;

describe('inAppPath', () => {
  it('reads a same-origin link as its path, search and hash', () => {
    expect(inAppPath(`${origin}${thread}?response=abc#x`, origin, anyPath)).toBe(
      `${thread}?response=abc#x`,
    );
  });

  it('leaves a link to another host alone', () => {
    expect(
      inAppPath(`https://staging.ping.sparklanguages.com${thread}`, origin, anyPath),
    ).toBeNull();
    expect(inAppPath('https://example.com/channels', origin, anyPath)).toBeNull();
  });

  it('leaves the same host on another scheme or port alone', () => {
    expect(inAppPath(`http://ping.sparklanguages.com${thread}`, origin, anyPath)).toBeNull();
    expect(inAppPath(`https://ping.sparklanguages.com:8443${thread}`, origin, anyPath)).toBeNull();
  });

  it('leaves a mailto link alone', () => {
    expect(inAppPath('mailto:jordi.puig@example.com', origin, anyPath)).toBeNull();
  });

  it('leaves a same-origin path the app has no route for alone', () => {
    const appPaths = (pathname: string) => pathname !== '/api/attachments/1';
    expect(inAppPath(`${origin}/api/attachments/1`, origin, appPaths)).toBeNull();
  });

  it('leaves an unparseable href alone', () => {
    expect(inAppPath('not a url', origin, anyPath)).toBeNull();
  });
});
